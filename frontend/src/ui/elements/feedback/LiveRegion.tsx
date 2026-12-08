import type { JSX } from 'solid-js';
import styles from './LiveRegion.module.css';

export interface LiveRegionProps {
  /**
   * What the region shows and reads out: plain text that appears or changes
   * after the user does something (the counts a picked list would add). Put
   * it inside a `<Show>` here, never the region inside the `<Show>`: the
   * region must be on the page before its content arrives.
   */
  children?: JSX.Element;
  /** `data-testid` on the region (e2e/TESTIDS.md). */
  testId?: string;
}

/*
 * LiveRegion — status text a screen reader reads out politely when it
 * appears or changes, without moving focus: what a choice the user just made
 * will do, shown as plain text rather than a banner (a success banner's tick
 * would say it is already done).
 *
 * Always mounted. A screen reader only follows a live region that exists
 * before its content changes, so a `role="status"` inserted together with its
 * text is often not read at all; this one stays on the page, empty, and its
 * content comes and goes inside it. While empty it is taken out of the flow
 * (but not hidden, which would drop it from the accessibility tree), so it
 * adds no gap to the stack it sits in.
 *
 * Polite and atomic: the whole region is read once the user is idle. For
 * something the user must act on now, use an `Alert` (`role="alert"`)
 * instead; for the outcome of a footer's own action, `ContentFooterMessage`.
 * No look of its own: the content brings its own text styles.
 */
export const LiveRegion = (props: LiveRegionProps): JSX.Element => (
  <div
    class={styles.region}
    role="status"
    aria-live="polite"
    aria-atomic="true"
    data-testid={props.testId}
  >
    {props.children}
  </div>
);
