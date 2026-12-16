import { createEffect, createRoot, createSignal, onCleanup } from 'solid-js';
import {
  pollSyncStatus,
  syncBlocked,
  syncStatus,
  syncWatchActive,
  triggerSync,
} from '../../api/syncStore';
import { isCentralServer } from '../../api/serverInfo';
import { hasPermissionInAnyStore } from '../../store/storeContext';
import { SYNC_TRIGGER_BACKSTOP_POLL_MS } from '../../config';
import { t } from '../../intl';
import {
  advanceTriggerState,
  armTrigger,
  IDLE_TRIGGER,
  type TriggerState,
} from './syncStatus';

/*
 * SYNC-03.25's busy machine, shared by BOTH ways a manual run starts — the
 * modal's Sync-now button and the bottom bar's status line (spec/chrome § sync
 * status). One machine, not one per surface: the two read the same substrate
 * run, and with separate machines a run armed in the modal never reads as
 * in-flight in the footer — for a fast-failing run (no isSyncing frame to
 * observe) the cell would sit on "Synced … ago" while the modal beside it
 * showed the run, exactly the disagreement OMS-REG-FTR-03.19 forbids.
 *
 * Module-scope state, like the substrate store's own signals: the armed run is
 * a session fact, not any component's.
 *
 * The advance is STORED, not derived at read. advanceTriggerState is pure over
 * (armed, status), but it is not idempotent over a REPLAYED status: its
 * `!prev.active` guard is what makes release one-way, and that guard only bites
 * on a state that was written back. Derived at read, the stored arm would keep
 * its pre-run signature for the whole session, so any later frame carrying that
 * same signature — and syncRunSignature exists precisely so "a stale pre-run
 * redelivery" hashes identically — would read as armed again, wedging the cell
 * on "Syncing…" with syncNow() a no-op until the next status frame.
 *
 * The effect needs an owner and there is no component to own it (both surfaces
 * share this one machine), so it gets a root of its own — never disposed, which
 * is correct: it lives exactly as long as the store signals it reads.
 */
const [trigger, setTrigger] = createSignal<TriggerState>(IDLE_TRIGGER);

createRoot(() => {
  createEffect(() => {
    const status = syncStatus();
    setTrigger(prev => advanceTriggerState(prev, status));
  });
  // Backstop: the armed state releases only on a status that moved on, and
  // the live channel is the only thing that delivers one unprompted. If its
  // frames don't arrive — a channel that died unnoticed, a frame the server
  // dropped — the cell would sit on "Syncing…" with Sync now a no-op until the
  // app restarts. Reading the status ourselves while armed bounds that.
  createEffect(() => {
    if (!trigger().active) return;
    const id = setInterval(
      () => void pollSyncStatus(),
      SYNC_TRIGGER_BACKSTOP_POLL_MS
    );
    onCleanup(() => clearInterval(id));
  });
  // The armed run belongs to the session it was armed in. Logging out stops
  // the watch; held past that, the backstop would keep polling from the login
  // page — each read refused as unauthenticated — and Sync now would start the
  // next session busy.
  createEffect(() => {
    if (!syncWatchActive()) setTrigger(IDLE_TRIGGER);
  });
});

/** A manual run is in flight, held from the click until the run's signature
 * moves on — even when it fails before any in-progress frame arrives. */
export const triggerActive = (): boolean => trigger().active;

/** Whether this user can start a sync. On a central server only a server
 * admin can (OMS-REG-SYNC-03.37/.38, issue #3352): every run ends with each
 * open session re-reading its data, and the scheduled sync brings the same
 * data in. Checked across all the user's stores, as the server does. On a
 * remote site anyone signed in can (OMS-REG-SYNC-03.39). */
export const canTriggerSync = (): boolean =>
  !isCentralServer() || hasPermissionInAnyStore('SERVER_ADMIN');

/** Why Sync now is unavailable to this user, or undefined while they can use
 * it — shown beside the modal's button and on the palette's Sync row, so both
 * give one reason (ui-standards › permission gating; KB-R3). */
export const syncWithheldReason = (): string | undefined =>
  canTriggerSync() ? undefined : t('messages.sync-now-server-admins-only');

/** Start a manual sync. A no-op while a run is already in flight (the status
 * line is aria-disabled, not disabled, so activation still reaches here; the
 * keyboard binding has no gate of its own at all), and while an administrator
 * has paused sync — the server would refuse, and arming the busy state with no
 * run to release it would wedge the cell on "Syncing…". Maintenance mode
 * (#840) is the exception: the server forces a manual sync past the pause.
 * Also a no-op for a user who can't trigger one (canTriggerSync), for the same
 * reason: the server would refuse. */
export const syncNow = (): void => {
  if (
    triggerActive() ||
    syncStatus()?.isSyncing ||
    syncBlocked() ||
    !canTriggerSync()
  )
    return;
  setTrigger(armTrigger(syncStatus()));
  // Fire-and-forget; a request that itself fails releases the busy state (the
  // failure surfaces through the global unexpected-error handling).
  void triggerSync().then(ok => {
    if (!ok) setTrigger(IDLE_TRIGGER);
  });
};
