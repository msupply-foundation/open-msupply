import { children, createMemo, Show, type JSX } from 'solid-js';
import * as KSelect from '@kobalte/core/select';
import { keepPopupOpenOnInsideContent } from './dismissInsideGuard';
import { kobalteValue } from './selectValue';
import { t } from '../../../intl';
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
} from '../../icons';
import { usePortalMount } from '../../utils/portalMount';
import type { FocusTarget } from '../../utils/createFocusTarget';
import styles from './Select.module.css';
import popupHeight from './popupHeight.module.css';

export interface SelectOption {
  value: string;
  label: string;
  /** Optional leading adornment (icon, or a coloured status dot). */
  adornment?: JSX.Element;
  /** Optional muted second line under the label. */
  description?: string;
  disabled?: boolean;
}

export interface SelectProps {
  label: string;
  /**
   * Name the trigger via `aria-label` instead of rendering a visible label —
   * for dense contexts (a table cell, or an externally-labelled FieldRow)
   * where a column header or row label already names the control. The
   * accessible name is unchanged. Mirrors TextField/Combobox.
   */
  hideLabel?: boolean;
  /**
   * An affordance rendered inline after the label text — the InfoTooltip help
   * icon whose bubble explains the field. Kept outside the label element so it
   * isn't part of the control's accessible name. Ignored under `hideLabel`.
   * As TextField.
   */
  labelInfo?: JSX.Element;
  options: SelectOption[];
  /**
   * The chosen option's value. Passing it at all makes the select controlled:
   * undefined (or a value no option has) shows nothing chosen, so resetting
   * the bound state empties the select. Leave it out only for a select that
   * keeps its own pick.
   */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /**
   * Offer a clear (✕) affordance beside the chevron while a value is
   * selected — for an OPTIONAL pick the user must be able to empty again (a
   * report filter's enum argument). Clearing calls `onClear`; the owner
   * empties its bound state. Requires controlled usage (`value`). Default
   * false — most selects are a must-have pick (a
   * direction, a rows-per-page count) where emptiness is meaningless. Hidden
   * while `disabled`.
   */
  clearable?: boolean;
  /** Called when the clear affordance is activated (see `clearable`). */
  onClear?: () => void;
  placeholder?: string;
  helperText?: string;
  /**
   * Error message — presence switches the control to the error state (red
   * border, `aria-invalid`), shown with an alert icon below the field in place
   * of `helperText`. Mirrors TextField's and Combobox's `error`.
   */
  error?: string;
  disabled?: boolean;
  /**
   * Marks the field required: an asterisk on the label (TextField's marker, so
   * a select and a text field read alike). Indication only — the gating stays
   * with the form's own confirm rule. No `aria-required`: the trigger is a
   * `<button>` (Kobalte gives it `aria-haspopup`, not a combobox role), and
   * ARIA does not allow the attribute there (axe `aria-allowed-attr`). The
   * asterisk is `aria-hidden`, so the label also carries a visually hidden
   * "Required"; the trigger takes its name from the label, so a screen reader
   * hears "Reason, Required" (WCAG 1.3.1, 3.3.2). Under `hideLabel` the
   * trigger's `aria-label` carries it instead.
   */
  required?: boolean;
  /**
   * Control size. 'default' is the form-field size; 'small' is a compact
   * variant for dense contexts like a toolbar or the pagination rows-per-page
   * control. Matches the shared input size scale (see --input-height*).
   */
  size?: 'default' | 'small';
  /**
   * Max-width CAP — opt-in, mirroring {@link TextField}. The default is `full`
   * (fill the container), so a select in a detail row, a form column or a
   * table cell aligns with the text fields beside it with nothing to pass.
   * Name a cap only when the data is short or the container is unbounded:
   * `compact` (10rem — the trigger box only, for a dense row like a page-header
   * toolbar or the pagination rows-per-page control; the selected value
   * ellipsises if it overruns), `short` (25rem) / `long` (37.5rem).
   */
  width?: 'compact' | 'short' | 'long' | 'full';
  class?: string;
  /**
   * `data-testid` for the trigger button (locale-stable test hook,
   * e2e/TESTIDS.md).
   */
  testId?: string;
  /**
   * A `createFocusTarget()` handle bound to the trigger button — for an owner
   * that focuses this select after an action. The trigger is internal to the
   * Kobalte composition, so a plain `ref` can't reach it.
   */
  focusTarget?: FocusTarget;
}

/*
 * The empty-option-set case. Kobalte's Select REFUSES to open on an empty
 * collection — its `open()` early-returns on `options.length <= 0`, and unlike
 * Combobox (`allowsEmptyCollection`) there is no prop to opt out. So a status
 * row inside the popup can never render: the popup never mounts, and the
 * trigger silently does nothing, which reads as a broken control (#906).
 *
 * The fix has to satisfy that length check, so the empty state IS an option: a
 * single DISABLED sentinel. Kobalte lists disabled options but won't select
 * them (`optionDisabled` below → `aria-disabled`, skipped by the selection
 * manager and by typeahead), and `.item[data-disabled]` already greys them —
 * so the row arrives muted and unselectable, with a screen reader announcing
 * "No options, dimmed". The value is never handed to a caller (see onChange).
 *
 * There is no search here, so the copy is not search-shaped: nothing the user
 * could type would populate this list.
 */
const NO_OPTIONS_VALUE = '__no-options__';

/*
 * Styled drop-down — Kobalte Select (headless). Same job as a native <select>
 * (pick one from a fixed list) but for when the closed control and the options
 * need RICH content the native <option> can't render: a status colour-dot, an
 * icon, a two-line option. One FLAT list, and a list that CANNOT change while
 * the popup is open (Kobalte's Select closes on an options change — which is
 * why a searchable or grouped set belongs on {@link Combobox}, whose grouped
 * mode holds pinned choices above labelled sections). Hand-rolling that means
 * re-implementing exactly what WCAG 2.2 grades — a role="listbox" popup,
 * typeahead, arrow / Home / End keys, focus return, RTL-aware placement.
 * Kobalte supplies that contract (the Solid analogue of the RnD prototype's
 * Radix Select — same reasoning, see its
 * UI_ELEMENTS.md); we own 100% of the markup + CSS, styled via Kobalte's
 * data-* state attributes.
 *
 * The public API mirrors the prototype's <Select>: string `value` in/out, with
 * the option objects resolved internally (Kobalte's own value model is the
 * option object).
 */
export const Select = (props: SelectProps) => {
  // Inside a Dialog, mount the listbox into the dialog element (top layer +
  // non-inert); outside one this is undefined and Kobalte's default <body>
  // portal is used.
  const portalMount = usePortalMount();
  let contentEl: HTMLElement | undefined;
  let triggerEl: HTMLButtonElement | undefined;
  const findOption = (value: string | undefined) =>
    value === undefined
      ? undefined
      : (props.options.find(o => o.value === value) ?? null);
  // A caller that passes `value` (even as undefined) owns the selection, so an
  // empty value is Kobalte's null ("no selection") — see selectValue.ts.
  // `clearable` implies that too. Only a select with no `value` prop at all is
  // left uncontrolled.
  const controlledValue = () =>
    kobalteValue(
      props.options,
      props.value,
      Boolean(props.clearable) || 'value' in props
    );
  // A disabled select cannot be cleared, so it offers no clear affordance.
  const showClear = () =>
    Boolean(props.clearable) && !props.disabled && !!findOption(props.value);

  // What Kobalte sees: the caller's options, or the disabled sentinel when it
  // has none (see NO_OPTIONS_VALUE). Resolution of `value` still runs against
  // the CALLER's options via findOption, so the sentinel can never become the
  // selection or be read back as a label.
  const options = createMemo<SelectOption[]>(() =>
    props.options.length === 0
      ? [
          {
            value: NO_OPTIONS_VALUE,
            label: t('label.no-options'),
            disabled: true,
          },
        ]
      : props.options
  );

  // The label element itself (text + required asterisk). A local component so
  // it renders fresh in either branch (bare, or beside labelInfo) — reusing
  // one JSX node across both would try to mount it in two places. As
  // TextField.
  // Resolved once — a JSX prop read twice builds two element trees
  // (kdd/solid-reactivity-pitfalls §3).
  const labelInfo = children(() => props.labelInfo);
  const Label = () => (
    <KSelect.Label class={styles.label}>
      {props.label}
      <Show when={props.required}>
        <span class={styles.required} aria-hidden="true">
          *
        </span>
        <span class={styles.srOnly}>, {t('messages.required-field')}</span>
      </Show>
    </KSelect.Label>
  );

  return (
    <KSelect.Root<SelectOption>
      class={props.class ? `${styles.field} ${props.class}` : styles.field}
      data-size={props.size ?? 'default'}
      data-width={props.width ?? 'full'}
      options={options()}
      optionValue="value"
      optionTextValue="label"
      optionDisabled="disabled"
      value={controlledValue()}
      defaultValue={findOption(props.defaultValue) ?? undefined}
      // The sentinel is disabled, so Kobalte won't select it — the guard keeps
      // that internal value from ever reaching a caller regardless.
      onChange={option =>
        option &&
        option.value !== NO_OPTIONS_VALUE &&
        props.onValueChange?.(option.value)
      }
      placeholder={props.placeholder ?? t('placeholder.select')}
      disabled={props.disabled}
      validationState={props.error ? 'invalid' : 'valid'}
      itemComponent={itemProps => (
        <KSelect.Item item={itemProps.item} class={styles.item}>
          <Show when={itemProps.item.rawValue.adornment}>
            <span class={styles.adornment}>
              {itemProps.item.rawValue.adornment}
            </span>
          </Show>
          <span class={styles.itemBody}>
            <KSelect.ItemLabel>
              {itemProps.item.rawValue.label}
            </KSelect.ItemLabel>
            <Show when={itemProps.item.rawValue.description}>
              <span class={styles.itemDescription}>
                {itemProps.item.rawValue.description}
              </span>
            </Show>
          </span>
          <KSelect.ItemIndicator class={styles.itemIndicator}>
            <CheckIcon />
          </KSelect.ItemIndicator>
        </KSelect.Item>
      )}
    >
      <Show when={!props.hideLabel}>
        <Show when={labelInfo()} fallback={<Label />}>
          {/* labelInfo sits OUTSIDE the label element, as a sibling: nested in
              it its accessible name would leak into the control's (the
              name-from-label computation concatenates descendant controls). */}
          <span class={styles.labelRow}>
            <Label />
            {labelInfo()}
          </span>
        </Show>
      </Show>
      {/* The clear affordance keeps its OWN slot beside the chevron (as
          Combobox — never swap it onto the pixel the benign chevron occupied).
          The trigger is a real <button>, so the ✕ can't nest inside it: a
          spacer reserves the slot in the trigger's flex row and the button
          overlays it from this wrapper. */}
      <div class={styles.control} data-error={props.error ? '' : undefined}>
        <KSelect.Trigger
          // Always a real callback: Kobalte forwards `ref` into its own
          // polymorphic element props, where a bare `undefined` is not the same
          // as an absent ref. Also held locally: the clear button removes
          // itself on activation, so it hands focus here (as Combobox's clear
          // refocuses its input).
          ref={(el: HTMLButtonElement) => {
            triggerEl = el;
            props.focusTarget?.ref(el);
          }}
          class={styles.trigger}
          data-testid={props.testId}
          // Under hideLabel the label (and its hidden "Required") isn't
          // rendered, and a FieldRow's asterisk is aria-hidden too, so the
          // name carries the required cue itself.
          aria-label={
            props.hideLabel
              ? props.required
                ? `${props.label}, ${t('messages.required-field')}`
                : props.label
              : undefined
          }
        >
          <KSelect.Value<SelectOption> class={styles.value}>
            {state => state.selectedOption().label}
          </KSelect.Value>
          <Show when={showClear()}>
            <span class={styles.clearSlot} aria-hidden="true" />
          </Show>
          <KSelect.Icon class={styles.triggerIcon}>
            <ChevronDownIcon />
          </KSelect.Icon>
        </KSelect.Trigger>
        <Show when={showClear()}>
          <button
            type="button"
            class={styles.clear}
            aria-label={t('label.clear-selection')}
            // Clearing removes this button (showClear turns false), so focus
            // must be handed to the trigger — dropped, it falls to <body> and
            // a keyboard user's next Tab restarts from the document top.
            onClick={() => {
              props.onClear?.();
              triggerEl?.focus();
            }}
          >
            <CloseIcon />
          </button>
        </Show>
      </div>
      {/* The error (icon + text, never colour alone) takes the helper's place,
          as TextField and Combobox. Kobalte's ErrorMessage renders only under
          validationState="invalid" and wires it into aria-describedby. */}
      <Show
        when={props.error}
        fallback={
          <Show when={props.helperText}>
            <KSelect.Description
              class={styles.helper}
              data-field-message="helper"
            >
              {props.helperText}
            </KSelect.Description>
          </Show>
        }
      >
        <KSelect.ErrorMessage class={styles.error} data-field-message="error">
          <AlertTriangleIcon class={styles.errorIcon} />
          {props.error}
        </KSelect.ErrorMessage>
      </Show>
      <KSelect.Portal mount={portalMount?.()}>
        <KSelect.Content
          ref={contentEl}
          class={`${styles.content} ${popupHeight.fitHeight}`}
          // Keep the listbox open only when a pointerdown lands inside this
          // popup's own content — Kobalte otherwise dismisses an option click
          // before it commits when the popup is mounted in a dialog (see
          // dismissInsideGuard). Any click outside the listbox — blank space,
          // another field — still closes it.
          onInteractOutside={keepPopupOpenOnInsideContent(() => contentEl)}
        >
          <KSelect.Listbox class={styles.listbox} data-scroll-rail="" />
        </KSelect.Content>
      </KSelect.Portal>
    </KSelect.Root>
  );
};
