import { Show, splitProps, type JSX } from 'solid-js';
import { ShortcutBadge } from '../keyboard/ShortcutBadge';
import { ariaKeyshortcuts, type Shortcut } from '../../utils/shortcuts';
import { callHandler, createDisabledReason } from './DisabledReason';
import styles from './IconButton.module.css';

export interface IconButtonProps extends Omit<
  JSX.ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label'
> {
  /** The icon to show (an SVG icon element). */
  icon: JSX.Element;
  /**
   * Accessible name — REQUIRED, because there's no visible text. Also used as
   * the title (hover tooltip).
   */
  label: string;
  /**
   * Semantic tone (maps to palette tokens in the CSS): 'neutral' (default),
   * 'danger'.
   */
  variant?: 'neutral' | 'danger';
  /**
   * Draw a border around the button (an outlined control) rather than a bare
   * icon.
   */
  bordered?: boolean;
  /**
   * Size: 'small' (dense, e.g. a table row action), 'medium' (default),
   * 'small-field' — the height of a small field (`--input-height-sm`, and its
   * touch height on a touch screen), for a button that sits in a row of small
   * fields and must line up with them — or 'large' — a control pressed over
   * and over at arm's length (the Afghanistan tally's counter steppers), and
   * the size that squares with a default-size field beside it.
   */
  size?: 'small' | 'medium' | 'small-field' | 'large';
  /**
   * The key binding this button answers (spec/keyboard KB-H1, S2) — the same
   * ONE prop `Button` takes, driving both `aria-keyshortcuts` and the hint
   * badge revealed while Alt or Ctrl is held, so the two cannot drift
   * (OMS-REG-KBD-01.26).
   *
   * An icon-only control needs it as much as a labelled one: the more-info
   * panel's show/hide pair is a `Button` on the way in (the app bar's _More_,
   * `Alt+M`) and an IconButton on the way out (the panel's close,
   * `Alt+Shift+M`), and a badge on only one of them advertises half the
   * binding.
   *
   * As with `Button`, the control does NOT dispatch the key — the screen
   * registers the action and the dispatcher runs it (kdd/keyboard-layer).
   */
  shortcut?: Shortcut;
  /**
   * Why the button is disabled — the `<Button>` contract (kdd/disabled-reason):
   * only read while `disabled`; the button stays focusable and a press, tap,
   * focus or hover shows the reason in a bubble instead of acting. The bubble
   * stands in for the `label` tooltip while it applies; `label` stays the
   * accessible name.
   */
  disabledReason?: string;
  /**
   * Test hook (e2e/TESTIDS.md). The reason bubble takes
   * `<id>-disabled-reason`.
   */
  'data-testid'?: string;
}

/*
 * IconButton — a compact, icon-only clickable control. The shared primitive
 * for the ad-hoc icon buttons around the app (table toolbar controls, table
 * row actions, panel actions): a plain <button> + CSS, no library (native
 * button owns the a11y contract). Because there's no visible label, `label` is
 * required and drives both aria-label and the hover title.
 *
 * `bordered` gives it an outlined box (for controls that need to read as
 * buttons, e.g. table row actions); without it, it's a bare hover-tinted icon.
 * `variant='danger'` tones a destructive action (delete). Sized small for
 * dense rows, medium otherwise. Distinct from <Button>, which is a full pill
 * with a text label; reach for IconButton when the icon IS the button.
 */
export const IconButton = (props: IconButtonProps): JSX.Element => {
  const [local, rest] = splitProps(props, [
    'icon',
    'label',
    'variant',
    'bordered',
    'size',
    'class',
    'type',
    'shortcut',
    'disabled',
    'disabledReason',
    'aria-describedby',
    'ref',
    'onClick',
    'onFocus',
    'onBlur',
    'onMouseEnter',
    'onMouseLeave',
  ]);
  // Disabled with a reason: aria-disabled, and the reason shown on press,
  // focus or hover (DisabledReason).
  const blocked = createDisabledReason(
    () => (local.disabled ? local.disabledReason || undefined : undefined),
    () => props['data-testid']
  );
  const isBlocked = () => blocked.reason() !== undefined;
  return (
    <button
      // Applied explicitly: Solid only compiles `ref` specially when it is a
      // static attribute, so one arriving through `{...rest}` would be lost.
      ref={el => {
        blocked.anchor(el);
        if (typeof local.ref === 'function')
          (local.ref as (e: HTMLButtonElement) => void)(el);
      }}
      type={local.type ?? 'button'}
      class={
        local.class ? `${styles.iconButton} ${local.class}` : styles.iconButton
      }
      data-variant={local.variant ?? 'neutral'}
      data-bordered={local.bordered ? '' : undefined}
      data-size={local.size ?? 'medium'}
      aria-label={local.label}
      // The reason's bubble stands in for the label tooltip while it
      // applies, by design.
      // eslint-disable-next-line no-restricted-syntax
      title={isBlocked() ? undefined : local.label}
      disabled={local.disabled && !isBlocked()}
      aria-disabled={isBlocked() ? 'true' : undefined}
      aria-describedby={
        isBlocked()
          ? [blocked.id, local['aria-describedby']].filter(Boolean).join(' ')
          : local['aria-describedby']
      }
      // Blocked, a press shows the reason and does nothing else.
      onClick={event => {
        if (isBlocked()) {
          event.preventDefault();
          blocked.show();
          return;
        }
        callHandler(local.onClick, event);
      }}
      onFocus={event => {
        if (isBlocked()) blocked.show();
        callHandler(local.onFocus, event);
      }}
      onBlur={event => {
        if (isBlocked()) blocked.hide();
        callHandler(local.onBlur, event);
      }}
      onMouseEnter={event => {
        if (isBlocked()) blocked.show();
        callHandler(local.onMouseEnter, event);
      }}
      onMouseLeave={event => {
        if (isBlocked()) blocked.hide();
        callHandler(local.onMouseLeave, event);
      }}
      // The ARIA grammar, not the platform spelling — the badge renders the
      // human form from the same value (KB-M1, OMS-REG-KBD-01.26).
      aria-keyshortcuts={
        local.shortcut ? ariaKeyshortcuts(local.shortcut) : undefined
      }
      {...rest}
    >
      {local.icon}
      <Show when={local.shortcut}>
        {shortcut => (
          // Placed BELOW the box rather than inside its corner: a key legend is
          // wider than a 2rem icon button, so the badge would cover the icon it
          // is annotating. Nothing here clips overflow (no ripple to contain),
          // so outside is available — see IconButton.module.css.
          <ShortcutBadge shortcut={shortcut()} class={styles.shortcutBadge} />
        )}
      </Show>
      <blocked.Bubble />
    </button>
  );
};
