import { InfoIcon } from '../../icons';
import { t } from '../../../intl';
import { Popover, type PopoverPlacement } from './Popover';
import styles from './InfoTooltip.module.css';

export interface InfoTooltipProps {
  /** The explanatory text shown in the bubble. */
  text: string;
  /**
   * Accessible name for the icon-only trigger (required for a11y). Defaults to
   * the localised "More information".
   */
  label?: string;
  /**
   * Emphasis. `'default'` is the quiet grey that brightens on hover, for a
   * marker beside a label. `'primary'` is the standing brand-toned mark for one
   * standing alone in a muted row (dashboard stats — the app's own treatment),
   * which tints its background on hover rather than brightening.
   */
  tone?: 'default' | 'primary';
  /** Preferred popover side/alignment. Default 'top'. */
  placement?: PopoverPlacement;
  /** `data-testid` stamped on the trigger button (e2e/TESTIDS.md). */
  triggerTestId?: string;
  /** Extra class on the trigger button, for a caller's sizing (DisabledReason). */
  triggerClass?: string;
  /**
   * Id of an element that describes the trigger, for its `aria-describedby`.
   * DisabledReason points it at the reason, so a keyboard user landing on the
   * mark hears it: the bubble's own text is only `aria-controls`-linked, which
   * screen readers don't read out.
   */
  describedBy?: string | undefined;
}

/*
 * InfoTooltip — a quiet info icon that reveals a short explanation in a popover
 * on hover / focus, and on click / tap too (so it opens on touch, where there
 * is no hover). The help-text sibling of Comment: a thin wrapper over the
 * native Popover (see kdd/own-simple-buy-hard), for the "?"/info affordance the
 * current app hangs off field labels and dashboard stats. Pass it to an input's
 * `labelInfo` slot to explain a field (e.g. the inbound Currency-tab rate), or
 * render it inline anywhere a term needs a gloss.
 */
export const InfoTooltip = (props: InfoTooltipProps) => (
  // The tone attribute rides the wrapper we own, not the trigger button: the
  // button belongs to Popover, and its typed `triggerProps` takes no data-*.
  <span class={styles.wrapper} data-tone={props.tone ?? 'default'}>
    <Popover
      openOnHover
      placement={props.placement ?? 'top'}
      trigger={<InfoIcon />}
      triggerLabel={props.label ?? t('label.more-information')}
      triggerClass={
        props.triggerClass
          ? `${styles.trigger} ${props.triggerClass}`
          : styles.trigger
      }
      triggerTestId={props.triggerTestId}
      triggerProps={{ 'aria-describedby': props.describedBy }}
      class={styles.panel}
    >
      <p class={styles.body}>{props.text}</p>
    </Popover>
  </span>
);
