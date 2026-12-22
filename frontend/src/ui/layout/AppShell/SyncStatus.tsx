import { Match, Show, Switch } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import {
  AlertTriangleIcon,
  ChevronsUpIcon,
  SyncIcon,
  WifiOffIcon,
  XCircleIcon,
} from '../../icons';
import { t } from '../../../intl';
import styles from './SyncStatus.module.css';

export interface SyncStatusProps {
  /**
   * The state, in a word or two, already resolved and localised by the host —
   * "Synced", "14 records queued", "Sync error". The shell stays
   * presentational: what the wire status MEANS is the sync-modal vertical's
   * derivation (spec/sync-modal › contract § Substrate).
   */
  label: string;
  /**
   * The quieter half of the line — "3 minutes ago" beside Synced, "last synced
   * 2 hours ago" beside a fault. Split from the label so the state itself is
   * what the eye lands on and the timing sits behind it; absent where the
   * label is the whole message (a queue count, a run in flight).
   */
  detail?: string;
  /**
   * How loudly the cell reads. Every escalation changes the GLYPH, so the
   * ladder stays readable without colour. Error alone also takes colour (issue
   * #519): the cell takes the default bar ground, with a red bar at its start,
   * a red label and a red-filled mark. The ground is what makes the red safe:
   * the bar's own colour is store data, which no hue could be held against
   * (see SyncStatus.module.css).
   */
  tone: 'neutral' | 'warning' | 'error';
  /**
   * Sync is not running and cannot, because the server is out of reach (issue
   * #1087). Its own level, below the tones — an outage is not a fault to answer
   * but a fact to report, and nothing is lost while it lasts. The cell recedes
   * AND takes the disconnected mark, which outranks any tone glyph: naming the
   * cause is more use than an alarm the user can do nothing about. Receding is
   * a loss of WEIGHT, never of contrast — this bar has none to spend (see the
   * measurements in SyncStatus.module.css), and an outage is the state with the
   * most to say.
   */
  dimmed?: boolean;
  /** A run is in flight — the sync glyph spins while true. */
  syncing?: boolean;
  /**
   * Start a manual sync. One click, no dialog (issue #9229): the status line
   * IS the trigger, because starting a sync is what a user reaching for this
   * cell almost always wants.
   */
  onSync: () => void;
  /**
   * The user can't start a sync (on a central server, only a server admin can:
   * issue #3352), so the status line opens the sync modal instead, which says
   * why. It does so even mid-run, and is named "Sync details" rather than
   * "Sync now" (OMS-REG-FTR-03.30).
   */
  opensDetails?: boolean;
  /**
   * Open the sync modal — the full run detail, behind its own small button so
   * the one-click path above stays unambiguous.
   */
  onDetails: () => void;
}

/*
 * The bottom bar's sync cell (spec/chrome § sync status) — the site's standing
 * sync signal, at the inline-end of the bar. It replaces the sidebar's former
 * Sync entry: that entry navigated nowhere, so a menu row was the wrong shape
 * for it, and the bar can carry the status in words rather than a bare badge.
 *
 * Two controls, deliberately split: the status line starts a sync on one click,
 * and the details button opens the modal. Making the line itself open the
 * modal would put a dialog between the user and the thing they came for;
 * making the whole cell sync would leave the run detail unreachable. (For a
 * user who can't start a sync, the line opens the modal too: see
 * `opensDetails`.)
 */

/*
 * The mark an escalated tone takes, in place of the sync glyph. Error is the
 * crossed circle rather than the exclamation circle: the two are barely
 * separable at 16px, and the crossed circle also says "did not happen", which
 * is what a failed run means.
 *
 * Escalation is a change of SHAPE — that is what keeps the ladder readable
 * without colour. The error mark is additionally filled red in CSS (via
 * `toneMark`), but the shape still carries the state on its own.
 */
const toneIcon = {
  warning: AlertTriangleIcon,
  error: XCircleIcon,
};

export const SyncStatus = (props: SyncStatusProps) => (
  <div
    class={styles.group}
    data-tone={props.tone}
    data-dimmed={props.dimmed ? '' : undefined}
    data-testid="footer-sync"
  >
    {/* aria-disabled, not disabled: a disabled control drops keyboard focus to
        the body at the very moment it was activated, and vanishes from the tab
        order mid-run. The guard below makes the in-flight no-op real; the
        shared trigger machine behind onSync additionally ignores re-fires
        (e.g. the keyboard binding), so the gate isn't only presentational. */}
    <button
      type="button"
      class={styles.cell}
      onClick={() => {
        if (props.opensDetails) props.onDetails();
        else if (!props.syncing) props.onSync();
      }}
      aria-disabled={props.syncing && !props.opensDetails ? 'true' : undefined}
      data-testid="footer-sync-now"
    >
      {/* The animated state rides a wrapper rather than the <svg> itself: the
          icon set's components take styling props, not state ones. */}
      <span
        class={styles.icon}
        data-syncing={props.syncing ? '' : undefined}
        aria-hidden="true"
      >
        {/* Order is the rule here, so read it top-down.

            A run in flight always keeps the sync glyph: it is the one that can
            spin, and "syncing" is not a fault state. Today no state is both
            in-flight and escalated (arming a run resets the tone to neutral),
            but the animation contract shouldn't rest on that holding.

            DIMMED OUTRANKS THE TONE. An unreachable server is a warning by the
            precedence ladder, yet it must not wear the same mark as a site that
            has gone stale: one says sync cannot happen, the other that sync is
            behind. Naming the cause outright — no connection — is more use than
            an alarm the user can do nothing about. */}
        <Switch fallback={<SyncIcon />}>
          <Match when={props.syncing}>
            <SyncIcon />
          </Match>
          <Match when={props.dimmed}>
            <WifiOffIcon />
          </Match>
          <Match when={props.tone !== 'neutral'}>
            <Dynamic
              component={toneIcon[props.tone === 'error' ? 'error' : 'warning']}
              class={styles.toneMark}
            />
          </Match>
        </Switch>
      </span>
      <span
        class={styles.srOnly}
      >{`${t(props.opensDetails ? 'button.sync-details' : 'button.sync-now')}: `}</span>
      <span class={styles.label}>{props.label}</span>
      <Show when={props.detail}>
        {/* The comma is read, not seen: on screen the lighter weight and the
            gap separate the two halves, while a screen reader (and any text
            assertion) gets one properly punctuated sentence rather than two
            clauses run together. */}
        <span class={styles.srOnly}>, </span>
        <span class={styles.detail}>{props.detail}</span>
      </Show>
    </button>
    {/* Announce the run starting (the visible response a sighted user gets from
        the glyph). Populated ONLY while in flight — a live region on the label
        itself would also announce every minutely re-age of "Synced … ago",
        turning a status line into a metronome. */}
    <span class={styles.srOnly} role="status">
      {props.syncing ? props.label : ''}
    </span>
    <button
      type="button"
      class={`${styles.cell} ${styles.details}`}
      onClick={() => props.onDetails()}
      title={t('button.sync-details')}
      aria-label={t('button.sync-details')}
      data-testid="footer-sync-details"
    >
      <span class={styles.icon} aria-hidden="true">
        <ChevronsUpIcon />
      </span>
    </button>
  </div>
);
