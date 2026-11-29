import {
  children,
  createSignal,
  createUniqueId,
  For,
  Show,
  type JSX,
} from 'solid-js';
import * as DropdownMenu from '@kobalte/core/dropdown-menu';
import { t } from '../../../intl';
import { ChevronDownIcon } from '../../icons';
import { createRipple } from '../../utils/createRipple';
import { WithDisabledReason } from '../feedback/DisabledReason';
import { usePortalMount } from '../../utils/portalMount';
import { Ripple } from './Ripple';
import { ShortcutBadge } from '../keyboard/ShortcutBadge';
import { ariaKeyshortcuts, type Shortcut } from '../../utils/shortcuts';
// The collapse tiers, shared with <Button> so the two can't drift.
import { collapseTier, type Collapsible } from './collapsible';
import {
  optionPickable,
  needsReasonMark,
  optionReason,
  splitButtonState,
} from './splitButtonState';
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
   * Why the entry is disabled — the "disable with reason" convention (prefer
   * disabling with an explanation over hiding an unavailable option;
   * ui-surface cross-cutting). Shown as a line of text under the entry's label,
   * so it can be read on a touch screen, where a hover tooltip never appears
   * (ui-standards/validation § permission gating); also the native title.
   */
  title?: string;
  /**
   * Why this option is withheld for a missing permission. The option shows
   * greyed, with the reason as text under its label, like `disabled`. While it is the
   * selected option, the MAIN half is disabled and the reason shows beside the
   * control behind the same info mark as `disabledReason`; the caret stays
   * live, so another option can still be picked (ui-standards/validation §
   * permission gating). An option that passes the key at all, even as
   * `undefined`, gives the control the mark's wrapper from the start.
   */
  disabledReason?: string | undefined;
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
   * this (with `disabledTitle`) over hiding the button when the action is
   * temporarily unavailable ("disable with an explanation" — ui-surface
   * cross-cutting).
   */
  disabled?: boolean;
  /**
   * Native tooltip shown while `disabled` — the reason the action is
   * unavailable.
   */
  disabledTitle?: string;
  /**
   * Why this action is withheld — the same prop `Button` takes. Set, it
   * disables the whole control and shows the reason beside it behind an info
   * mark that opens on tap, focus and hover (ui-standards/validation §
   * permission gating). Use this, not `disabledTitle`, for a missing
   * permission: a hover title never shows on a tablet. The mark gets
   * `<testId>-disabled-reason`.
   */
  disabledReason?: string | undefined;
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
  // Which half is closed, and why (splitButtonState.ts): busy, `disabled` or
  // the control's reason close both, so the halves and the ripples agree; the
  // selected option's reason closes the main half alone, so the caret can
  // still pick another option.
  const gate = () => splitButtonState(props, selectedOption());
  const controlReason = () => props.disabledReason || undefined;
  const inert = () => gate().caretInert;
  const reason = () => gate().reason;
  const mainInert = () => gate().mainInert;
  const reasonId = createUniqueId();
  // JSX-element props are lazy getters, and `icon` is read twice below (the
  // <Show> test + the insertion) — raw reads would create the passed element
  // twice per evaluation. Resolve once, as <Button> does
  // (kdd/solid-reactivity-pitfalls §3).
  const icon = children(() => props.icon);
  // The main half's tooltip: the unavailability reason while disabled, else
  // the label it is currently wearing — but only when collapsing is on, since
  // a visible label needs no tooltip repeating it.
  const mainTitle = () => {
    if (reason()) return undefined;
    if (props.disabled) return props.disabledTitle;
    if (collapseTier(props.collapsible) === undefined) return undefined;
    return props.mainLabel ?? selectedOption()?.label;
  };

  const control = (
    <div class={styles.split} data-variant={variant()}>
      {/* aria-live so a label swap is announced — the outcome flash, and the
          selection change on a menu pick. Always present: a live region has to
          exist BEFORE the text changes for the change to be announced. */}
      <button
        type="button"
        class={styles.main}
        data-variant={variant()}
        data-testid={props.testId ? `${props.testId}-main` : undefined}
        // '' = the phone tier, 'narrow' = the whole narrow-viewport range; the
        // CSS matches the bare attribute for the first and the value for the
        // second, so 'narrow' collapses at both widths (see ./collapsible).
        data-collapsible={collapseTier(props.collapsible)}
        disabled={mainInert()}
        aria-busy={props.loading || undefined}
        aria-describedby={reason() ? reasonId : undefined}
        aria-live="polite"
        // The ARIA grammar, not the platform spelling — the badge below renders
        // the human form from the same value (KB-M1, OMS-REG-KBD-01.26).
        aria-keyshortcuts={
          props.shortcut ? ariaKeyshortcuts(props.shortcut) : undefined
        }
        title={mainTitle()}
        onClick={() => {
          if (!mainInert()) props.onAction?.(selectedValue());
        }}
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
      </button>

      <DropdownMenu.Root placement="bottom-end" gutter={4}>
        <DropdownMenu.Trigger
          class={styles.caret}
          data-variant={variant()}
          data-testid={props.testId ? `${props.testId}-dropdown` : undefined}
          aria-label={props.menuLabel ?? t('label.more-options')}
          disabled={inert()}
          aria-describedby={controlReason() ? reasonId : undefined}
          title={
            props.disabled && !controlReason() ? props.disabledTitle : undefined
          }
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
          <DropdownMenu.Content class={styles.content}>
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
                  disabled={!optionPickable(option)}
                  title={optionReason(option)}
                  onSelect={() => {
                    if (optionPickable(option)) pick(option.value);
                  }}
                >
                  <span class={styles.itemText}>
                    {option.label}
                    <Show when={optionReason(option)}>
                      {reasonText => (
                        <span
                          class={styles.itemReason}
                          data-testid={
                            props.testId
                              ? `${props.testId}-option-${option.value}-reason`
                              : undefined
                          }
                        >
                          {reasonText()}
                        </span>
                      )}
                    </Show>
                  </span>
                </DropdownMenu.Item>
              )}
            </For>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
  // Wrapped with its reason's mark by WithDisabledReason (see there).
  const wrapped = needsReasonMark(props, props.options);
  return (
    <WithDisabledReason
      wrapped={wrapped}
      id={reasonId}
      reason={reason()}
      testId={props.testId}
      control={control}
    />
  );
};
