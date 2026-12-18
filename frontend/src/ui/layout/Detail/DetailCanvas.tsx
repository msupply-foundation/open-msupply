import type { JSX } from 'solid-js';
import styles from './DetailCanvas.module.css';

/*
 * DetailCanvas — the grouped-panels detail layout's page: a shaded background
 * with one centred column, capped at a reading width, in which a record's
 * DetailCard panels stack. Every page that shows the same record uses it, so
 * the panels sit at the same width and position whatever surrounds them (a
 * Configure page, a store's item page).
 *
 * It also sets the panels' look inside it: flat (a hairline, no shadow),
 * medium corners and small titles, so a page of several panels reads as one
 * sheet rather than a stack of raised cards.
 *
 * Brought over from the Configure prototype (#3326) for the record pages built
 * next; see UI_ELEMENTS.md.
 */
export const DetailCanvas = (props: {
  /** Fill the host's height and scroll inside (a Page body with fillBody). */
  scroll?: boolean;
  children: JSX.Element;
}): JSX.Element => (
  <div
    class={styles.canvas}
    data-scroll={props.scroll ? '' : undefined}
    data-testid="detail-canvas"
  >
    <div class={styles.column}>{props.children}</div>
  </div>
);
