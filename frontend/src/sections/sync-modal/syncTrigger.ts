import {
  createEffect,
  createRoot,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import {
  pollSyncStatus,
  readSyncStatusUnlessPending,
  syncBlocked,
  syncStatus,
  syncWatchActive,
  triggerSync,
} from '../../api/syncStore';
import {
  SYNC_NOW_STATUS_WAIT_MS,
  SYNC_TRIGGER_BACKSTOP_POLL_MS,
} from '../../config';
import {
  advanceTriggerState,
  armTrigger,
  AWAITING_STATUS_TRIGGER,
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

const startSync = (): void => {
  setTrigger(armTrigger(syncStatus()));
  // Fire-and-forget; a request that itself fails releases the busy state (the
  // failure surfaces through the global unexpected-error handling).
  void triggerSync().then(ok => {
    if (!ok) setTrigger(IDLE_TRIGGER);
  });
};
// Sync now pressed before the first status, now that one has arrived (or the
// wait is over): a run already going or a paused site needs no sync of ours.
const startAwaitedSync = (): void => {
  if (syncStatus()?.isSyncing || syncBlocked()) setTrigger(IDLE_TRIGGER);
  else startSync();
};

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
  // Not while awaiting the first status: that wait reads for itself, and a
  // backstop read would overtake a slow read already on its way.
  createEffect(() => {
    if (!trigger().active || trigger().sig === null) return;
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
  // Sync now pressed before the first status: start the run once ANY status
  // arrives — the read the press asked for, or the session's own first read
  // that overtook it — or once the wait is over without one.
  createEffect(() => {
    if (trigger() !== AWAITING_STATUS_TRIGGER) return;
    if (syncStatus() != null) return untrack(startAwaitedSync);
    const id = setTimeout(startAwaitedSync, SYNC_NOW_STATUS_WAIT_MS);
    onCleanup(() => clearTimeout(id));
  });
});

/** A manual run is in flight, held from the click until the run's signature
 * moves on — even when it fails before any in-progress frame arrives. */
export const triggerActive = (): boolean => trigger().active;

/** Start a manual sync. A no-op while a run is already in flight (the status
 * line is aria-disabled, not disabled, so activation still reaches here; the
 * keyboard binding has no gate of its own at all), and while an administrator
 * has paused sync — the server would refuse, and arming the busy state with no
 * run to release it would wedge the cell on "Syncing…". Maintenance mode
 * (#840) is the exception: the server forces a manual sync past the pause. */
export const syncNow = (): void => {
  if (triggerActive() || syncStatus()?.isSyncing || syncBlocked()) return;
  if (syncStatus() != null) return startSync();
  // Pressed before the first status has arrived (the page has just loaded; the
  // session's first read waits for the live channel, up to ~1 s). Busy from the
  // click, as always, but the run can't start yet: armed with no status, the
  // first one to land, however old, would release the busy state at once, and
  // whether sync is paused isn't known either. So the status is read first,
  // and the effect above starts the run when it arrives.
  setTrigger(AWAITING_STATUS_TRIGGER);
  readSyncStatusUnlessPending();
};
