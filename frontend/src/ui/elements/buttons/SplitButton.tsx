import { children, createSignal, For, Show, type JSX } from 'solid-js';
import * as DropdownMenu from '@kobalte/core/dropdown-menu';
import { t } from '../../../intl';
import { ChevronDownIcon } from '../../icons';
import { createRipple } from '../../utils/createRipple';
import { usePortalMount } from '../../utils/portalMount';
import { Ripple } from './Ripple';
import { ShortcutBadge } from '../keyboard/ShortcutBadge';
import { ariaKeyshortcuts, type Shortcut } from '../../utils/shortcuts';
// The collapse tiers, shared with <Button> so the two can't drift.
import { collapseTier, type Collapsible } from './collapsible';
import { createDisabledReason } from './DisabledReason';
import { splitButtonState } from './splitButtonState';
import styles from './SplitButton.module.css';

export interface SplitButtonOption {
  value: string;
  label: string;
  /**
   * A non-selectable entry (shown greyed, can't be picked) — e.g. a
   * past/current status in a
   *  status-change menu that lists every status for context. */
  disabled?: boolean;
  /**
   * Why a disabled entry can't be picked, shown as text under its label
   * (ui-standards/controls § blocked affordances: dimmed, with a textual
   * marker). Words in the menu, not a tooltip: picking a disabled entry does
   * nothing, so a reason behind a tap or hover would never be found on touch
   * (kdd/disabled-reason). Only read while `disabled`.
   */
  disabledReason?: string;
}

interface SplitButtonProps {
  /** Leading icon for the main action. */
  icon?: JSX.Element;
  /**
   * Tone (ui-standards #btn-split): 'primary' (filled action blue, default) for
   * a dominant action, or 'secondary' (outlined) for a supporting toolbar split
   * (e.g. Export). Ghost/danger don't apply to split buttons.
   */
  variant?: 'primary' | 'secondary';
  options: SplitButtonOption[];
  /**
   * Controlled selected value; omit for uncontrolled (defaults to first
   * option).
   */
  value?: string;
  defaultValue?: string;
  /** Fired when the selection changes via the menu. */
  onValueChange?: (value: string) => void;
  /**
   * Fired when the main action runs — either the main (left) button is clicked,
   * or a menu item is picked (which selects AND acts, like the app's
   * SplitButton/ExportSelector).
   */
  onAction?: (value: string) => void;
  /**
   * Menu picks SELECT ONLY (update the main button's action) instead of also
   * running it — the status-change convention: pick "Shipped" from the menu,
   * then the main "Confirm Shipped" click acts. Default false (pick acts,
   * like the export selector).
   */
  menuSelectsOnly?: boolean;
  /** Accessible name for the caret trigger (it has no visible text). */
  menuLabel?: string;
  /**
   * Busy state: swaps the main button's icon for a spinner and makes the WHOLE
   * control inert (both halves disabled, `aria-busy` on the main button), so an
   * in-flight action can't re-fire from either half. The `<Button>` `loading`
   * contract, applied to the pair.
   */
  loading?: boolean;
  /**
   * Overrides the main button's visible label WITHOUT touching the menu (whose
   * entries keep their own labels, so the selection stays readable). For the
   * in-place outcome report — the main button briefly reads "Exported" /
   * "Export failed", then reverts (ui-standards/controls.md § action feedback,
   * never a toast). Paired with an `icon` swap by the caller.
   */
  mainLabel?: string;
  /**
   * Disable the whole control — both the main action and the caret menu. Prefer
   * this (with `disabledReason`) over hiding the button when the action is
   * temporarily unavailable ("disable with an explanation" — ui-surface
   * cross-cutting).
   */
  disabled?: boolean;
  /**
   * Why the control is disabled — the `<Button>` contract
   * (kdd/disabled-reason). Only read while `disabled`. The main half then looks
   * disabled but stays focusable, and a press, tap, focus or hover shows the
   * reason in a bubble instead of acting; the caret stays plainly disabled, as
   * its menu has nothing to offer.
   */
  disabledReason?: string;
  /**
   * Collapse the MAIN half to just its icon to save space (the `<Button>`
   * `collapsible` contract, same two tiers — `true` for phone widths <600px,
   * `'narrow'` for the whole narrow-viewport range ≤1023px). Only meaningful
   * with an `icon`. The caret half never collapses: it is already icon-only,
   * and its menu keeps every option's full label, so the collapsed control
   * still names what it does. The main label stays in the DOM (visually
   * hidden) as the accessible name, and doubles as the button's tooltip —
   * unlike `<Button>`, no `title` to pass, since the label is the control's
   * own selected option.
   */
  collapsible?: Collapsible;
  /**
   * Test-hook prefix (e2e/TESTIDS.md): stamps `<testId>-main` on the main
   * button, `<testId>-dropdown` on the caret, and `<testId>-option-<value>`
   * on each menu item (e.g. `status-change-button`, `export-csv`).
   */
  testId?: string;
  /**
   * The key binding this control answers (spec/keyboard KB-H1, S2) — the same
   * one prop `Button` takes, driving both `aria-keyshortcuts` and the hint badge
   * so the two cannot drift (OMS-REG-KBD-01.26).
   *
   * It lands on the MAIN half, which is what the binding runs: the prescription
   * detail's `Alt+L` prints labels (the main action) and `Alt+V` confirms the
   * selected status, neither of which opens the caret menu. As with `Button`,
   * this control does not dispatch the key — the screen registers the action.
   */
  shortcut?: Shortcut;
}

/*
 * Split button — a primary action glued to a dropdown caret (Solid port of the
 * RnD prototype's ExportButton). There's no "split button" primitive: we
 * compose a plain <button> (runs the selected action) with a Kobalte
 * DropdownMenu (caret → choose an option). Mirrors the app's
 * SplitButton/ExportSelector: picking an option selects it AND runs the action.
 *
 * Each half gets its OWN ripple (inside the button, above its fill) — a single
 * ripple at the .split level would sit behind the halves and be hidden by their
 * opaque hover fill. The menu is portaled to <body>, so it inherits `dir` from
 * <html> and mirrors in RTL.
 */
export const SplitButton = (props: SplitButtonProps) => {
  const [internal, setInternal] = createSignal(
    props.defaultValue ?? props.options[0]?.value
  );
  const selectedValue = () => props.value ?? internal();
  const selectedOption = () =>
    props.options.find(o => o.value === selectedValue()) ?? props.options[0];

  const mainRipple = createRipple();
  const caretRipple = createRipple();
  // Inside a modal dialog the menu must mount in the dialog, or it opens
  // behind it and takes no clicks (ui/utils/portalMount).
  const portalMount = usePortalMount();

  const pick = (value: string) => {
    setInternal(value);
    props.onValueChange?.(value);
    if (!props.menuSelectsOnly) props.onAction?.(value);
  };

  const variant = () => props.variant ?? 'primary';
  // Busy is inertness on top of any caller-set disabled — one accessor so both
  // halves and the ripples agree.
  // A disabled selected option closes the main half alone, with its own
  // reason, so the caret can still pick another (splitButtonState).
  const state = () => splitButtonState(props, selectedOption());
  const inert = () => state().caretInert;
  const mainInert = () => state().mainInert;
  // Disabled with a reason: the main half is aria-disabled and shows it on
  // press, focus or hover (DisabledReason). Not while busy.
  const blocked = createDisabledReason(
    () => state().reason,
    () => (props.testId ? `${props.testId}-main` : undefined)
  );
  const isBlocked = () => blocked.reason() !== undefined;
  // JSX-element props are lazy getters, and `icon` is read twice below (the
  // <Show> test + the insertion) — raw reads would create the passed element
  // twice per evaluation. Resolve once, as <Button> does
  // (kdd/solid-reactivity-pitfalls §3).
  const icon = children(() => props.icon);
  // The main half's tooltip: the label it is currently wearing, but only when
  // collapsing is on, since a visible label needs no tooltip repeating it.
  // None while a disabled reason applies: its bubble stands in.
  const mainTitle = () => {
    if (isBlocked()) return undefined;
    if (collapseTier(props.collapsible) === undefined) return undefined;
    return props.mainLabel ?? selectedOption()?.label;
  };

  return (
    <div class={styles.split} data-variant={variant()}>
      {/* aria-live so a label swap is announced — the outcome flash, and the
          selection change on a menu pick. Always present: a live region has to
          exist BEFORE the text changes for the change to be announced. */}
      <button
        ref={blocked.anchor}
        type="button"
        class={styles.main}
        data-variant={variant()}
        data-testid={props.testId ? `${props.testId}-main` : undefined}
        // '' = the phone tier, 'narrow' = the whole narrow-viewport range; the
        // CSS matches the bare attribute for the first and the value for the
        // second, so 'narrow' collapses at both widths (see ./collapsible).
        data-collapsible={collapseTier(props.collapsible)}
        disabled={mainInert() && !isBlocked()}
        aria-disabled={isBlocked() ? 'true' : undefined}
        aria-describedby={isBlocked() ? blocked.id : undefined}
        aria-busy={props.loading || undefined}
        aria-live="polite"
        // The ARIA grammar, not the platform spelling — the badge below renders
        // the human form from the same value (KB-M1, OMS-REG-KBD-01.26).
        aria-keyshortcuts={
          props.shortcut ? ariaKeyshortcuts(props.shortcut) : undefined
        }
        title={mainTitle()}
        onClick={event => {
          if (isBlocked()) {
            event.preventDefault();
            blocked.show();
            return;
          }
          if (!mainInert()) props.onAction?.(selectedValue());
        }}
        onFocus={() => isBlocked() && blocked.show()}
        onBlur={() => isBlocked() && blocked.hide()}
        onMouseEnter={() => isBlocked() && blocked.show()}
        onMouseLeave={() => isBlocked() && blocked.hide()}
        onPointerDown={event => {
          // Guarded INSIDE the handler: event props aren't reactive, so a
          // handler chosen at JSX time would go stale when `loading` flips.
          if (!mainInert()) mainRipple.onPointerDown(event);
        }}
      >
        {/* Spinner replaces the icon while loading (the <Button> contract). */}
        <Show
          when={props.loading}
          fallback={
            <Show when={icon()}>
              <span class={styles.icon}>{icon()}</span>
            </Show>
          }
        >
          <span class={styles.spinner} aria-hidden="true" />
        </Show>
        <span class={styles.label}>
          {props.mainLabel ?? selectedOption()?.label}
        </span>
        {/* The badge positions itself against this half, which is already
            `position: relative` (and `overflow: hidden`) for its ripple — the
            same positioning contract Button provides. */}
        <Show when={props.shortcut}>
          {shortcut => <ShortcutBadge shortcut={shortcut()} />}
        </Show>
        <Ripple ripples={mainRipple.ripples()} onDone={mainRipple.dismiss} />
        <blocked.Bubble />
      </button>

      <DropdownMenu.Root placement="bottom-end" gutter={4}>
        <DropdownMenu.Trigger
          class={styles.caret}
          data-variant={variant()}
          data-testid={props.testId ? `${props.testId}-dropdown` : undefined}
          aria-label={props.menuLabel ?? t('label.more-options')}
          disabled={inert()}
          onPointerDown={event => {
            if (!inert()) caretRipple.onPointerDown(event);
          }}
        >
          <ChevronDownIcon class={styles.caretIcon} />
          <Ripple
            ripples={caretRipple.ripples()}
            onDone={caretRipple.dismiss}
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal mount={portalMount?.()}>
          <DropdownMenu.Content class={styles.content} data-scroll-rail="">
            <For each={props.options}>
              {option => (
                <DropdownMenu.Item
                  class={styles.item}
                  data-testid={
                    props.testId
                      ? `${props.testId}-option-${option.value}`
                      : undefined
                  }
                  data-current={
                    option.value === selectedValue() ? 'true' : undefined
                  }
                  disabled={option.disabled}
                  onSelect={() => {
                    if (!option.disabled) pick(option.value);
                  }}
                >
                  <Show
                    when={option.disabled && option.disabledReason}
                    fallback={option.label}
                  >
                    {reason => (
                      <span class={styles.itemText}>
                        {option.label}
                        <span
                          class={styles.itemReason}
                          data-testid={
                            props.testId
                              ? `${props.testId}-option-${option.value}-disabled-reason`
                              : undefined
                          }
                        >
                          {reason()}
                        </span>
                      </span>
                    )}
                  </Show>
                </DropdownMenu.Item>
              )}
            </For>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
};
