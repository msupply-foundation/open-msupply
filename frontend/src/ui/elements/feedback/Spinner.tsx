import { Show } from 'solid-js';
import type { JSX } from 'solid-js';
import { t } from '../../../intl';
import styles from './Spinner.module.css';

export interface SpinnerProps {
  /**
   * Accessible label announced to screen readers (the spinner has role=status).
   * Defaults to "Loading…". Pass a more specific label where it helps.
   */
  label?: string;
  /**
   * Diameter, in rem. Default 2rem. The ring scales to this; stroke stays
   * proportional (0.15em). Sizing in rem keeps it scaling with the root font
   * size like the rest of the UI.
   */
  sizeRem?: number;
  /**
   * Diameter, in em of the text around it, in place of `sizeRem`: for a ring
   * inside a line of text, which follows the text's size (a busy
   * InlineLinkButton).
   */
  sizeEm?: number;
  /**
   * A ring beside a control that already says it is busy (`aria-busy`): drawn
   * only, so hidden from screen readers, with no `role="status"` or label,
   * which would announce the wait a second time.
   */
  decorative?: boolean;
  /**
   * Centre the spinner in a block that fills its container (for a full-body
   * loading state — e.g. a Suspense fallback). Default false renders just the
   * inline ring.
   */
  center?: boolean;
  /** Test id on the outer element, for e2e (e.g. a table "loading" hook). */
  'data-testid'?: string;
}

/*
 * A standalone spinning-ring loading indicator — the general-purpose sibling of
 * the Button's in-flight spinner (same ring + keyframes idea, factored out).
 * Colour follows `currentColor`, size is a rem prop (or an em one inside a
 * line of text), and it carries role=status + an accessible label so a screen
 * reader announces the wait — unless `decorative`, where the control beside
 * it already says it is busy.
 * prefers-reduced-motion slows it rather than stopping (a stopped ring reads as
 * broken). Used centred in the DataTable's initial-load state, and inline in
 * a busy InlineLinkButton.
 */
export const Spinner = (props: SpinnerProps): JSX.Element => {
  const ring = (
    <span
      class={styles.spinner}
      role={props.decorative ? undefined : 'status'}
      aria-label={props.decorative ? undefined : (props.label ?? t('loading'))}
      aria-hidden={props.decorative ? 'true' : undefined}
      style={{
        'font-size':
          props.sizeEm === undefined
            ? `${props.sizeRem ?? 2}rem`
            : `${props.sizeEm}em`,
      }}
      data-testid={props.center ? undefined : props['data-testid']}
    />
  );
  return (
    <Show when={props.center} fallback={ring}>
      <div class={styles.center} data-testid={props['data-testid']}>
        {ring}
      </div>
    </Show>
  );
};
