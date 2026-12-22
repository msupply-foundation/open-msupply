import {
  createEffect,
  createMemo,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
  type Component,
} from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { Dialog } from '../../ui/elements/feedback/Dialog';
import { Alert } from '../../ui/elements/feedback/Alert';
import { ErrorDetails } from '../../ui/elements/feedback/ErrorDetails';
import { Button } from '../../ui/elements/buttons/Button';
import { CancelButton } from '../../ui/elements/buttons/StandardButtons';
import { Spinner } from '../../ui/elements/feedback/Spinner';
import { ProgressList, type ProgressStep } from '../../ui/sync/ProgressList';
import { CheckCircleIcon, SyncIcon, SettingsIcon } from '../../ui/icons';
import { t, tPlural, localisedDate, localisedTime } from '../../intl';
import {
  syncStatus,
  pushQueueCount,
  liveConnected,
  pollSyncStatus,
  syncPaused,
  syncBlocked,
  maintenanceMode,
  syncApiPaused,
} from '../../api/syncStore';
import { isCentralServer } from '../../api/serverInfo';
import { hasPermission } from '../../store/storeContext';
import { SYNC_POLL_INTERVAL_MS } from '../../config';
import { allowSleep, keepAwake } from '@/platform/keepAwake';
import {
  durationUnits,
  statusLineKind,
  syncDurationParts,
  toSyncOverview,
  type SyncBackfill,
} from './syncStatus';
import {
  canTriggerSync,
  syncNow,
  syncWithheldReason,
  triggerActive,
} from './syncTrigger';
import { syncErrorSummary } from './syncErrors';
import { syncStepIcon } from './syncStepIcons';
import styles from './SyncModal.module.css';

// Time-of-day if the run finished today, otherwise the date (SYNC-03.21).
const isSameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/*
 * The sync modal (spec/sync-modal S1) — the app's window onto sync health: the
 * status line, the phase list, a failed run's error, the last-successful
 * notice, and the Sync-now trigger. Host-contract export the shell lazy-mounts
 * (contract.md § Substrate); its own lazy chunk.
 *
 * Reads the shared substrate store for status/count/liveness and adds only its
 * two residual obligations (SYNC-03.22): one immediate poll on open when NO
 * status is cached (the channel may be down, or its first frame skipped), and
 * the fast fallback poll while open AND the live channel is down. The live
 * channel, its transport-ack liveness, reconnection, poll supersession, the
 * fire-and-forget trigger, and the post-run app refresh all live in the
 * substrate.
 */
export const SyncModal: Component<{
  open: boolean;
  onClose: () => void;
}> = props => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();

  const overview = createMemo(() =>
    toSyncOverview(syncStatus(), {
      operational: true,
      centralServer: isCentralServer(),
    })
  );
  const statusKind = () =>
    statusLineKind(
      overview(),
      pushQueueCount(),
      syncPaused(),
      maintenanceMode()
    );

  // SYNC-03.22: fetch once on open when nothing is cached (the channel may be
  // down, or its first frame skipped — contract.md § Records to push). Fires
  // exactly once per open while uncached; a landed status flips the guard.
  createEffect(() => {
    if (props.open && syncStatus() == null) void pollSyncStatus();
  });

  // SYNC-03.22: the fast fallback interval, only while open and the live
  // channel is down (the substrate store drops a stale poll once live data
  // resumes).
  createEffect(() => {
    if (!props.open || liveConnected()) return;
    const id = setInterval(() => void pollSyncStatus(), SYNC_POLL_INTERVAL_MS);
    onCleanup(() => clearInterval(id));
  });

  // SYNC-03.25: Sync-now busy state — held from the click, through the pre-run
  // gap, until the run ends. Keyed on the run-status signature (not the
  // isSyncing transition), so a run that errors before any in-progress frame is
  // observed still releases the button for a retry. The machine is the SHARED
  // one (syncTrigger.ts): the bottom bar's status line runs the same, so a run
  // armed on either surface reads as in-flight on both.
  const busy = createMemo(
    () =>
      triggerActive() ||
      (overview()?.isSyncing ?? false) ||
      overview() === undefined
  );

  // SYNC-03.33–.35: keep the device awake while the modal is open and a run is
  // syncing. Not busy(), which is also true from the click. A memo, so
  // progress updates don't release and retake the lock.
  const keepScreenOn = createMemo(
    () => props.open && overview()?.isSyncing === true
  );
  createEffect(() => {
    if (!keepScreenOn()) return;
    void keepAwake();
    onCleanup(() => void allowSleep());
  });

  // Server-admin only: closes the modal and opens Configure › Sync, home of
  // the sync settings.
  const onSettings = () => {
    props.onClose();
    navigate(`/${params.storeId}/configure/sync`);
  };

  const lastSuccessTime = (finished: string): string =>
    isSameLocalDay(new Date(finished), new Date())
      ? localisedTime(finished)
      : localisedDate(finished);

  const lastSuccessDuration = (started: string, finished: string): string =>
    durationUnits(syncDurationParts(started, finished))
      .map(unit => tPlural(unit.key, unit.count))
      .join(' ');

  const progressSteps = (): ProgressStep[] =>
    overview()?.steps.map(s => ({
      label: t(s.label),
      started: s.started,
      finished: s.finished,
      done: s.done,
      total: s.total,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
      icon: syncStepIcon[s.kind],
      // Locale-stable per-phase test hook, derived from the phase's locale key
      // ('sync-status.pull-central' -> 'sync-phase-pull-central') so the id
      // can't drift from the phase it marks (e2e/TESTIDS.md § Sync modal).
      testId: `sync-phase-${s.label.replace(/^sync-status\./, '')}`,
    })) ?? [];

  // The run's backfill descriptions (V7 only; empty for an ordinary run). Shown
  // under a "Special syncs" disclosure below the phase list, the same
  // expandable pattern as the error panel's "More information".
  const backfills = (): SyncBackfill[] => overview()?.backfills ?? [];
  const backfillLabel = (b: SyncBackfill): string =>
    b.kind === 'all-store-data'
      ? t('sync-status.description.all-store-data', { storeName: b.storeName })
      : t('sync-status.description.table-name', { tableName: b.tableName });

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title={t('sync')}
      titleHidden
      closeButton
      widthRem={36}
      testId="sync-modal"
      // No confirm semantics: Sync Now is a trigger, not a Save — Enter from
      // the (buttonless) body must not start a sync run.
      enterConfirms={false}
      // Action row — in the Dialog's actions slot, so it sticks to the modal's
      // bottom edge and takes the house footer (dismiss first, emphasised
      // action last, under the hairline) like every other modal's buttons.
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={props.onClose}
          />
          <Show when={hasPermission('SERVER_ADMIN')}>
            <Button
              variant="secondary"
              icon={<SettingsIcon />}
              onClick={onSettings}
            >
              {t('settings')}
            </Button>
          </Show>
          <Button
            variant="primary"
            icon={<SyncIcon />}
            loading={busy()}
            // Disabled, not merely no-op, while paused: the server refuses
            // the trigger, so the control must read as unavailable. Not in
            // maintenance mode, where the server forces the run (#840). The
            // same on central for a user who isn't a server admin
            // (SYNC-03.37), with the notice below saying why.
            disabled={syncBlocked() || !canTriggerSync()}
            disabledReason={syncWithheldReason()}
            onClick={syncNow}
            data-testid="sync-now-button"
          >
            {t('button.sync-now')}
          </Button>
        </>
      }
    >
      <div class={styles.content}>
        {/* Status band: the precedence status line above the phase list. */}
        <div class={styles.band}>
          <Switch>
            <Match when={statusKind() === 'waiting'}>
              <Spinner sizeRem={1.5} />
            </Match>
            <Match when={statusKind() === 'syncing'}>
              <p class={styles.statusLine} data-testid="sync-status-line">
                {t('sync-info.syncing')}
              </p>
            </Match>
            <Match when={statusKind() === 'maintenance'}>
              <p class={styles.statusLine} data-testid="sync-status-line">
                {t('sync-info.maintenance')}
              </p>
            </Match>
            <Match when={statusKind() === 'paused'}>
              <p class={styles.statusLine} data-testid="sync-status-line">
                {t('sync-info.paused')}
              </p>
            </Match>
            <Match when={statusKind() === 'records-to-push'}>
              <p class={styles.statusLine} data-testid="sync-status-line">
                {tPlural('label.records-to-push', pushQueueCount() ?? 0)}
              </p>
            </Match>
            <Match when={statusKind() === 'nothing-to-push'}>
              <p class={styles.statusLine} data-testid="sync-status-line">
                {t('label.no-records-to-push')}
              </p>
            </Match>
          </Switch>
          <Show when={overview()}>
            {ov => (
              <ProgressList
                steps={progressSteps()}
                variant="primary"
                error={ov().error != null}
                testId="sync-phases"
              />
            )}
          </Show>
          {/* "Special syncs" — the run's backfill descriptions, behind the same
              disclosure the error panel uses. Only when the run carries any. */}
          <Show when={backfills().length}>
            <details class={styles.specialSyncs}>
              <summary>
                {t('sync-status.linked-sync-requests', {
                  count: backfills().length,
                })}
              </summary>
              <ul class={styles.specialSyncsList}>
                <For each={backfills()}>{b => <li>{backfillLabel(b)}</li>}</For>
              </ul>
            </details>
          </Show>
        </div>

        {/* Paused notice — who can lift it. Shown whenever paused, even beside
            a run still finishing, so the user knows nothing follows it. */}
        <Show
          when={!maintenanceMode()}
          fallback={
            <Alert severity="warning" testId="sync-maintenance-alert">
              {t('messages.sync-maintenance-mode')}
            </Alert>
          }
        >
          <Show when={syncPaused()}>
            <Alert severity="warning" testId="sync-paused-alert">
              {t('messages.sync-paused')}
            </Alert>
          </Show>
        </Show>

        {/* Central only: the sync API pause. This modal reports central's own
            runs, which the API pause doesn't stop, so without this nothing
            outside Settings says remote sites are being refused. Maintenance
            mode holds the pause and has its own notice, as in Settings. */}
        <Show when={syncApiPaused() && !maintenanceMode()}>
          <Alert severity="warning" testId="sync-api-paused-alert">
            {t('messages.sync-api-paused-modal')}
          </Alert>
        </Show>

        {/* Error panel — only when the latest run errored (SYNC-03.28). */}
        <Show when={overview()?.error}>
          {err => {
            const errorSummary = () => syncErrorSummary(err().variant);
            const hintText = () => {
              const h = errorSummary().hint;
              return h ? t(h) : undefined;
            };
            return (
              <Alert severity={errorSummary().severity ?? 'error'}>
                <div>{t(errorSummary().summary)}</div>
                <ErrorDetails detail={err().fullError} hint={hintText()} />
              </Alert>
            );
          }}
        </Show>

        {/* Central, for a user who isn't a server admin: why Sync now is
            unavailable, and that the data still arrives (SYNC-03.37). */}
        <Show when={!canTriggerSync()}>
          <Alert severity="info" testId="sync-admins-only-alert">
            {t('messages.sync-admins-only-on-central')}
          </Alert>
        </Show>

        {/* Last-successful notice — only when idle and error-free (SYNC-03.21). The
            banner is neutral; the check icon overrides the glyph and the
            message text carries the success tint. */}
        <Show
          when={overview()?.succeeded ? overview()?.lastSuccessful : undefined}
        >
          {last => (
            <Alert
              severity="neutral"
              icon={CheckCircleIcon}
              testId="sync-last-successful"
            >
              <span class={styles.successText}>
                {t('messages.last-successful-sync-time-and-duration', {
                  time: lastSuccessTime(last().finished),
                  duration: lastSuccessDuration(
                    last().started,
                    last().finished
                  ),
                })}
              </span>
            </Alert>
          )}
        </Show>
      </div>
    </Dialog>
  );
};
