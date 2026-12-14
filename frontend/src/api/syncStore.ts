import { createRoot, createSignal, on, createEffect } from 'solid-js';
import { graphqlFetch } from './graphql';
import type { SyncStatusFragment } from './initialisation.generated';
import {
  ManualSync,
  SyncInfoUpdated,
  SyncStatusAndQueue,
} from './initialisation.generated';
import { subscribe } from './subscription';
import { checkAuth, reLoginRequired } from '../auth/authContext';
import { refetchStoreContext, currentStoreId } from '../store/storeContext';
import { masterListsResource } from '../domain/masterList/masterListResource';
import { invalidateCustomTranslations } from '../intl';

// The shared operational sync-status source (substrate: consumed by the app
// chrome's sync indicator and the sync-modal vertical — spec/sync-modal
// › contract § Substrate). One subscription fanned out to every consumer,
// polling only while the live channel is down; the initialisation screen is
// pre-session and runs its own poll instead.
//
// The store exposes the RAW status fragment: which phases a surface displays
// (the phase-visibility matrix) is the sync-modal vertical's rule, generated
// from spec — not baked in here.

const [syncStatus, setSyncStatus] = createSignal<SyncStatusFragment>();
// Records to push. Fed by the subscription or, on the polling fallback, by the
// query — the same server value either way (spec/sync-modal/contract.md
// § Records to push).
const [pushQueueCount, setPushQueueCount] = createSignal<number>();
// Whether the live channel is delivering; consumers poll only while it isn't.
const [liveConnected, setLiveConnected] = createSignal(false);
// The admin pause (Admin > Sync settings). Carried on every poll and every
// live frame — the server re-emits a frame when the switch flips, since a
// paused site produces no sync frames of its own to carry the change.
const [syncPaused, setSyncPaused] = createSignal(false);
// Central maintenance mode (#840), carried beside the pause: while on, a manual
// sync runs despite the pause, so the sync controls stay available.
const [maintenanceMode, setMaintenanceMode] = createSignal(false);
// Central's sync API pause (central only; always false on a remote), carried
// and re-emitted the same way.
const [syncApiPaused, setSyncApiPaused] = createSignal(false);

export {
  syncStatus,
  pushQueueCount,
  liveConnected,
  syncPaused,
  maintenanceMode,
  syncApiPaused,
};

/** Whether a manual sync would be refused: paused, and not in maintenance mode
 * (where the server forces a manual sync past the pause). */
export const syncBlocked = (): boolean => syncPaused() && !maintenanceMode();

const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
// A connection must stay up this long before its failure restarts the backoff.
// The acknowledgement alone proves nothing: a subscription the server refuses
// (an expired session) is acknowledged and then completed a few ms later, so
// resetting at the acknowledgement would retry — and re-read the status — every
// second until the user signs back in.
const RECONNECT_STABLE_MS = 10_000;

// Whether the watch is running — from the shell's mount (a session exists) to
// its teardown (logout). Read by the Sync-now machine, which must not outlive
// the session it was armed in.
const [watching, setWatching] = createSignal(false);
export const syncWatchActive = watching;
let disposeSubscription: (() => void) | undefined;
let reconnectTimer: number | undefined;
let reconnectDelay = RECONNECT_BASE_MS;
let establishedAt: number | undefined;
let wasSyncing = false;
let disposeReconnectTriggers: (() => void) | undefined;
// Status reads: see pollSyncStatus.
let pollGeneration = 0;
let liveDeliveries = 0;
let pendingGeneration: number | undefined;

// The session's first status read (#3299). The stream sends no initial frame,
// so every established channel is followed by a read (onEstablished below), and
// on a page load that read is the first one. Reading as well while the channel
// connects would send the same request twice, and reading INSTEAD, before the
// channel is up, would miss a change made between the read and the
// subscription starting: on a slow connection, most of a second. Read once the
// channel is acknowledged, that gap shrinks to the moment between the
// subscribe frame going out and the server starting the subscription. So the
// first read waits for the channel, but no longer than this: if the channel is
// slow or refused, the status is read without it.
const FIRST_READ_WAIT_MS = 1_000;
let firstReadTimer: number | undefined;
let firstReadDone = false;
const cancelFirstReadTimer = () => {
  if (firstReadTimer != null) clearTimeout(firstReadTimer);
  firstReadTimer = undefined;
};
const firstRead = () => {
  cancelFirstReadTimer();
  if (firstReadDone || !watching()) return;
  firstReadDone = true;
  void pollSyncStatus();
};

// Spec (sync-modal › After a run completes; SYNC-03.31): when a run observed
// while the app is open completes, re-read the session user (store list), the
// entered store's preferences + permissions, the shared caches, and custom
// translations — by direct call (kdd/explicit-composition), no re-login.
//
// ⚠ These writes land every couple of seconds under whatever screen is open,
// so an UNCHANGED response must publish nothing — no notification, no remount,
// no focus loss (spec: an unchanged refresh is imperceptible, SYNC-03.32).
// graphqlFetch's structural sharing makes that hold for reads published
// straight off the response, and storeScopedResource's noSuspense memo makes
// it hold for the shared caches (absorbing both resource.state churn and a
// fetcher that derives); anything ADDED to this hook must keep it holding —
// publish the fetched object directly, read a store-scoped cache via
// noSuspense(), or derive through an owned memo (kdd/state-management
// decision 5; kdd/solid-reactivity-pitfalls §16).
// Locations are NOT a shared cache anymore — each view fetches them locally (a
// fresh view mount re-reads, and the stocktake detail view refetches after
// every line save), so there is no global locations cache to refresh here.
const onRunCompleted = () => {
  void checkAuth();
  if (currentStoreId() != null) void refetchStoreContext(currentStoreId());
  void masterListsResource.refetch();
  void invalidateCustomTranslations();
};

const handleStatus = (status: SyncStatusFragment | null | undefined) => {
  if (status == null) return;
  setSyncStatus(status);
  if (wasSyncing && !status.isSyncing) onRunCompleted();
  wasSyncing = status.isSyncing;
};

const connect = () => {
  reconnectTimer = undefined;
  if (!watching()) return;
  disposeSubscription = subscribe(SyncInfoUpdated, undefined, {
    // The transport acknowledgement proves the channel — NOT the first
    // delivery: the server only pushes on change, so a healthy subscription
    // on a quiet site delivers nothing, and consumers must stop their
    // fallback polling as soon as the channel is up (the sync modal would
    // otherwise poll for its whole lifetime).
    onEstablished: () => {
      establishedAt = Date.now();
      setLiveConnected(true);
      // This connection's read below is the session's first, if none was made.
      firstReadDone = true;
      cancelFirstReadTimer();
      // The stream sends no initial frame, so whatever changed while the
      // channel was down — a run that started or finished, records queued —
      // would otherwise stay unseen until the next change. One read catches
      // up (dropped if a live frame lands first).
      void pollSyncStatus();
    },
    onData: data => {
      // The delivery counter invalidates any in-flight fallback poll (see
      // below).
      liveDeliveries++;
      setLiveConnected(true);
      setPushQueueCount(data.syncInfoUpdated.numberOfRecordsInPushQueue);
      setSyncPaused(data.syncInfoUpdated.isSyncPaused);
      setMaintenanceMode(data.syncInfoUpdated.isMaintenanceMode);
      setSyncApiPaused(data.syncInfoUpdated.isSyncApiPaused);
      handleStatus(data.syncInfoUpdated.syncStatus);
    },
    onFailure: () => {
      // The transport is fail-once; reconnection lives here. Spec (sync-modal ›
      // The modal's status display): an interruption must not degrade live
      // updates for the rest of the session.
      setLiveConnected(false);
      disposeSubscription?.();
      disposeSubscription = undefined;
      // Not waiting out the reconnect for the first read.
      firstRead();
      if (
        establishedAt != null &&
        Date.now() - establishedAt >= RECONNECT_STABLE_MS
      )
        reconnectDelay = RECONNECT_BASE_MS;
      establishedAt = undefined;
      if (!watching()) return;
      reconnectTimer = window.setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
    },
  });
};

// While the channel is down, reconnect at once — rather than waiting out a
// backoff that may have grown to RECONNECT_MAX_MS — when the reason it was down
// has likely passed: the page is visible again (screen on, app resumed), or the
// user has just signed back in (every attempt while the session was expired
// was refused).
const reconnectNow = () => {
  if (!watching() || reconnectTimer == null) return;
  clearTimeout(reconnectTimer);
  reconnectDelay = RECONNECT_BASE_MS;
  connect();
};
const onVisibilityChange = () => {
  if (document.visibilityState === 'visible') reconnectNow();
};

// Idempotent; the shell starts the watch once a session exists (the
// subscription authenticates via the session cookie) and stops it on teardown.
export const startSyncWatch = (): void => {
  if (watching()) return;
  setWatching(true);
  firstReadDone = false;
  firstReadTimer = window.setTimeout(firstRead, FIRST_READ_WAIT_MS);
  document.addEventListener('visibilitychange', onVisibilityChange);
  createRoot(dispose => {
    disposeReconnectTriggers = dispose;
    createEffect(
      on(
        reLoginRequired,
        (required, wasRequired) => {
          if (wasRequired && !required) reconnectNow();
        },
        { defer: true }
      )
    );
  });
  connect();
};

export const stopSyncWatch = (): void => {
  setWatching(false);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  disposeReconnectTriggers?.();
  disposeReconnectTriggers = undefined;
  if (reconnectTimer != null) clearTimeout(reconnectTimer);
  reconnectTimer = undefined;
  cancelFirstReadTimer();
  // The next session's watch starts its backoff afresh.
  reconnectDelay = RECONNECT_BASE_MS;
  establishedAt = undefined;
  disposeSubscription?.();
  disposeSubscription = undefined;
  setLiveConnected(false);
  // The status belongs to the session it was read in. Logging out doesn't
  // reload the page, so kept, the next session would open on the last one's
  // status rather than "Waiting…", and Sync now would arm against a run that
  // finished meanwhile. A read still on its way is dropped too.
  pollGeneration++;
  wasSyncing = false;
  setSyncStatus(undefined);
  setPushQueueCount(undefined);
  setSyncPaused(false);
  setMaintenanceMode(false);
  setSyncApiPaused(false);
};

// One poll of status + count — the fallback consumers run on an interval while
// the live channel is down and their surface is visible. `background` keeps a
// failed poll out of the global unexpected-error modal (the next tick — or the
// reconnecting live channel — retries), and a response that lands after the
// live channel has resumed is dropped: the subscription only pushes on change,
// so a stale poll result would otherwise stick until the next run.
export const pollSyncStatus = async (): Promise<void> => {
  const generation = ++pollGeneration;
  const deliveriesAtStart = liveDeliveries;
  pendingGeneration = generation;
  const result = await graphqlFetch(
    SyncStatusAndQueue,
    {},
    { background: true }
  ).finally(() => {
    if (pendingGeneration === generation) pendingGeneration = undefined;
  });
  if (result.kind !== 'success') return;
  // Superseded by a newer poll, by a live frame that arrived meanwhile, or by
  // the session ending.
  if (generation !== pollGeneration || liveDeliveries !== deliveriesAtStart)
    return;
  setPushQueueCount(result.data.numberOfRecordsInPushQueue);
  setSyncPaused(result.data.isSyncPaused);
  setMaintenanceMode(result.data.isMaintenanceMode);
  setSyncApiPaused(result.data.isSyncApiPaused);
  handleStatus(result.data.latestSyncStatus);
};

// For a surface that has no status yet — Sync now pressed before the first
// one (syncTrigger.ts), the chrome cell after a failed read: read the status,
// unless a read that can still publish is already on its way. A new read would
// overtake that one (see above), and on a slow connection the status would
// then arrive later than if nothing had been done. A read already overtaken,
// or left over from the last session, doesn't count: it will publish nothing.
// Before the session's first read has gone out, this is that read.
export const readSyncStatusUnlessPending = (): void => {
  if (!firstReadDone) return firstRead();
  if (pendingGeneration !== pollGeneration) void pollSyncStatus();
};

// Spec (sync-modal › Viewing and triggering): fire-and-forget — acknowledged
// immediately, the run reports through the status stream; triggering during a
// run is a no-op server-side. Unexpected failures surface globally; the
// returned flag only lets the trigger control release its busy state.
export const triggerSync = async (): Promise<boolean> => {
  const result = await graphqlFetch(ManualSync, {});
  return result.kind === 'success';
};
