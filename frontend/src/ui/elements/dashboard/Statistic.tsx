import { Show } from 'solid-js';
import { A } from '@solidjs/router';
import { t } from '../../../intl';
import { InfoTooltip } from '../feedback/InfoTooltip';
import { StatusChip } from '../feedback/StatusChip';
import { Num } from '../typography/Num';
import type { DisplayedNumber } from '../../../intl/numberDisplay';
import styles from './Statistic.module.css';

export interface StatisticProps {
  /** Short label describing the metric, already translated. */
  label: string;
  /**
   * The value, already locale-formatted — or a displayed number (a rounded
   * figure's text with its exact value), which then hovers and announces the
   * exact figure like any Num.
   */
  value: string | DisplayedNumber;
  /**
   * Link target — the list this metric drills into. OMIT it for a stat with no
   * drill-down: the row then renders as plain text, not a link. Never pass a
   * link to the page the stat is already on — that is a link that goes nowhere.
   */
  href?: string;
  /** Optional explanatory tooltip, already translated. */
  info?: string;
  /** Raise an alert emphasis (e.g. emergency requisitions > 0). */
  alert?: boolean;
  /**
   * The translated alert text (e.g. "Needs attention"), shown as a red status
   * chip beneath the stat when `alert` is set — the meaning is carried by the
   * chip's text, never by colour alone (accessibility § colour independence).
   */
  alertLabel?: string;
  /** e2e testid — the stat's published id (e2e/TESTIDS.md § Dashboard). */
  testId?: string;
}

/*
 * A single dashboard statistic (ui-standards § Dashboard): a big value beside
 * its label (one row of a panel's vertical list; the value sits in a right-
 * aligned column so rows line up). With an `href` the value+label pair is a
 * link into the list it counts — hand-rolled, pure CSS + a semantic <a> (the
 * router's <A>), so it carries a real link role and accessible name for free.
 * WITHOUT one it renders as plain text: a metric with no drill-down must not
 * ship an interactive element that does nothing (a self-link would announce as
 * a link and lead nowhere — accessibility § assistive-tech parity), so the link
 * affordances (hover underline, focus ring, pointer) are scoped to the anchor.
 * When `alert` is set a red "needs attention" StatusChip appears beneath —
 * matching the current app, whose value stays normal and whose emphasis is the
 * chip.
 *
 * `info` renders an InfoTooltip (primary tone — the app's standing brand-toned
 * mark). Its trigger is a <button>, which may not nest inside an <a>, so the
 * marker is a SIBLING of the link and the stat itself is the wrapper — which is
 * what carries the testid, keeping the published hook around value + label +
 * link + marker.
 */
export const Statistic = (props: StatisticProps) => {
  // One body, rendered inside whichever container the href decides. A function
  // (not a stored element) so each branch instantiates its own — only one ever
  // mounts (kdd/solid-reactivity-pitfalls §3: never reuse a JSX value twice).
  const shown = (): DisplayedNumber =>
    typeof props.value === 'string' ? { text: props.value } : props.value;
  const body = () => (
    <>
      <span class={styles.value}>
        <Num value={shown()} />
      </span>
      {/* A space between the two, though the gap already lays them apart:
          without it the link's text reads "0Units", which doesn't contain
          its aria-label "0 Units" (WCAG 2.5.3 Label in Name, #3221). */}{' '}
      <span class={styles.label}>{props.label}</span>
    </>
  );

  return (
    <div class={styles.stat} data-testid={props.testId}>
      <div class={styles.row}>
        <Show
          when={props.href}
          fallback={
            // No drill-down: plain text. No aria-label either — it exists to
            // give the LINK its accessible name; on a non-interactive row the
            // value and label are already read in order.
            <div class={styles.main}>{body()}</div>
          }
        >
          {href => (
            <A
              href={href()}
              class={styles.main}
              aria-label={`${shown().exact ?? shown().text} ${props.label}${
                props.alert && props.alertLabel ? `, ${props.alertLabel}` : ''
              }`}
            >
              {body()}
            </A>
          )}
        </Show>
        {/* Named after the stat: a panel of markers all called "More
            information" names none of them. */}
        <Show when={props.info}>
          {info => (
            <InfoTooltip
              text={info()}
              tone="primary"
              label={t('label.more-information-about', { name: props.label })}
            />
          )}
        </Show>
      </div>
      <Show when={props.alert && props.alertLabel}>
        <span class={styles.alert}>
          <StatusChip label={props.alertLabel!} colour="var(--error-main)" />
        </span>
      </Show>
    </div>
  );
};
