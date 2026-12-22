import { createRoot, createSignal, on, createEffect } from 'solid-js';
import { graphqlFetch } from './graphql';
import type { SyncStatusFragment } from './initialisation.generated';
import {
  ManualSync,
  SyncInfoUpdated,
  SyncStatusAndQueue,
} from './initialisation.generated';
import { subscribe } from './subscription';
import { checkAuth, noSiteAccess, reLoginRequired } from '../auth/authContext';
import { refetchStoreContext, currentStoreId } from '../store/storeContext';
import { invalidateCustomTranslations } from '../intl';
import { loadInBackground } from '../staleBundle';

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
// Whether the server has answered with a status this session — a live frame or
// a successful read — even an answer of "none": a standalone central server
// never syncs, so it has no status to give. The sync cell retries its read
// until then, and must stop once the answer is in, status or not (#3299).
const [syncStatusAnswered, setSyncStatusAnswered] = createSignal(false);

export {
  syncStatus,
  syncStatusAnswered,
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
// resetting at the acknowledgement would retry every second until the user
// signs back in.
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

// The session's first status (#3299). The subscription's first frame is the
// status as it stands — the server starts listening for changes before reading
// it, so nothing changed in between is missed — and needs no read of ours on
// connect or reconnect. A read while the channel connects would only repeat it.
// So the first status waits for the channel, but no longer than this: if the
// channel is slow or refused, the status is read without it.
const FIRST_READ_WAIT_MS = 1_000;
let firstReadTimer: number | undefined;
let firstReadDone = false;
const firstRead = () => {
  if (firstReadTimer != null) clearTimeout(firstReadTimer);
  firstReadTimer = undefined;
  if (firstReadDone || !watching()) return;
  firstReadDone = true;
  void pollSyncStatus();
};

// Spec (sync-modal › After a run completes; SYNC-03.31): when a run observed
// while the app is open completes, re-read the session user (store list), the
// entered store's preferences + permissions, every shared cache of synced data
// (sharedCaches.ts), and custom translations — by direct call
// (kdd/explicit-composition), no re-login.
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
// Locations are NOT a shared cache — each view fetches them locally (a
// fresh view mount re-reads, and the stocktake detail view refetches after
// every line save), so there is no global locations cache to refresh here.
const onRunCompleted = async () => {
  void invalidateCustomTranslations();
  // The user check goes first: if the sync removed their last store, the
  // store-scoped reads would only add permission-denied modals over the notice.
  await checkAuth();
  if (noSiteAccess()) return;
  if (currentStoreId() != null) void refetchStoreContext(currentStoreId());
  // Loaded on demand, not imported: the cache modules belong to the screens
  // that read them, and a static import would put them all in the up-front
  // bundle. A cache whose module isn't loaded yet has no reader to refresh.
  // In the background: on a tab left open across a server upgrade the fetch
  // fails, and that must not reload the page under whatever is being edited.
  void loadInBackground(() => import('./sharedCaches')).then(m =>
    m?.invalidateSharedCaches()
  );
};

const handleStatus = (status: SyncStatusFragment | null | undefined) => {
  setSyncStatusAnswered(true);
  if (status == null) return;
  setSyncStatus(status);
  if (wasSyncing && !status.isSyncing) void onRunCompleted();
  wasSyncing = status.isSyncing;
};

const connect = () => {
  reconnectTimer = undefined;
  if (!watching()) return;
  disposeSubscription = subscribe(SyncInfoUpdated, undefined, {
    // The transport acknowledgement proves the channel — NOT the first
    // delivery: the server skips the first frame if it can't read the status,
    // and after it pushes only on change, so a healthy subscription on a
    // quiet site can deliver nothing for a long time. Consumers must stop
    // their fallback polling as soon as the channel is up (the sync modal
    // would otherwise poll for its whole lifetime).
    onEstablished: () => {
      establishedAt = Date.now();
      setLiveConnected(true);
      // The subscription's first frame carries the status as it stands, so
      // no read here: on a page load it is the session's first status, and
      // after a reconnect it catches up on whatever changed while the channel
      // was down. If the server can't read the status for it, the frame is
      // skipped: at session start the sync cell's minutely read covers it;
      // after a reconnect the status shown stays until the next change. The
      // wait for a read stops here, but the first read is only done once a
      // frame lands: a channel that fails before then still reads at once.
      if (firstReadTimer != null) clearTimeout(firstReadTimer);
      firstReadTimer = undefined;
    },
    onData: data => {
      firstReadDone = true;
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
  setSyncStatusAnswered(false);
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
  if (firstReadTimer != null) clearTimeout(firstReadTimer);
  firstReadTimer = undefined;
  // The next session's watch starts its backoff afresh.
  reconnectDelay = RECONNECT_BASE_MS;
  establishedAt = undefined;
  disposeSubscription?.();
  disposeSubscription = undefined;
  setLiveConnected(false);
};

// One poll of status + count — the fallback consumers run on an interval while
// the live channel is down and their surface is visible. `background` keeps a
// failed poll out of the global unexpected-error modal (the next tick — or the
// reconnecting live channel — retries), and a response that lands after the
// live channel has resumed is dropped: the subscription only pushes on change,
// so a stale poll result would otherwise stick until the next run.
let pollGeneration = 0;
let liveDeliveries = 0;
export const pollSyncStatus = async (): Promise<void> => {
  const generation = ++pollGeneration;
  const deliveriesAtStart = liveDeliveries;
  const result = await graphqlFetch(
    SyncStatusAndQueue,
    {},
    { background: true }
  );
  if (result.kind !== 'success') return;
  // Superseded by a newer poll, or by a live frame that arrived meanwhile.
  if (generation !== pollGeneration || liveDeliveries !== deliveriesAtStart)
    return;
  setPushQueueCount(result.data.numberOfRecordsInPushQueue);
  setSyncPaused(result.data.isSyncPaused);
  setMaintenanceMode(result.data.isMaintenanceMode);
  setSyncApiPaused(result.data.isSyncApiPaused);
  handleStatus(result.data.latestSyncStatus);
};

// Spec (sync-modal › Viewing and triggering): fire-and-forget — acknowledged
// immediately, the run reports through the status stream; triggering during a
// run is a no-op server-side. Unexpected failures surface globally; the
// returned flag only lets the trigger control release its busy state.
export const triggerSync = async (): Promise<boolean> => {
  const result = await graphqlFetch(ManualSync, {});
  return result.kind === 'success';
};
