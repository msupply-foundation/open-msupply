import { createMemo, createSignal, For, Show, type JSX } from 'solid-js';
import * as KCombobox from '@kobalte/core/combobox';
import { t } from '../../../intl';
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
} from '../../icons';
import { usePortalMount } from '../../utils/portalMount';
import { isNearScrollEnd } from '../../utils/createPaginatedSearch';
import { sameServerOptions, serverModeOptions } from './multiSelectLogic';
import { HighlightFirstMatch } from './HighlightFirstMatch';
import { keepPopupOpenOnInsideContent } from './dismissInsideGuard';
import styles from './MultiSelect.module.css';
import popupHeight from './popupHeight.module.css';

export interface MultiSelectProps<T> {
  label: string;
  items: T[];
  itemToString: (item: T) => string;
  /**
   * Unique string key per item (list identity + form value). Defaults to
   * itemToString — override when labels can collide.
   */
  itemToValue?: (item: T) => string;
  /** Controlled selection — the parent owns the array. */
  selectedItems: T[];
  onChange: (items: T[]) => void;
  renderItem?: (item: T) => JSX.Element;
  placeholder?: string;
  helperText?: string;
  /**
   * Error message — presence switches the control to the error state (red
   * border, `aria-invalid`) and shows the message as icon + text below it,
   * displacing `helperText`. As <Combobox> and <TextField>: nothing is
   * conveyed by colour alone.
   */
  error?: string;
  /**
   * `data-testid` for the error message (locale-stable test hook,
   * e2e/TESTIDS.md). As <Combobox>'s errorTestId.
   */
  errorTestId?: string;
  /**
   * Control size. 'default' is the form-field size; 'small' is the compact
   * variant for dense contexts (e.g. cards). Matches the shared input size
   * scale (see --input-height*).
   */
  size?: 'default' | 'small';
  /**
   * Max-width CAP — opt-in, TextField's vocabulary and TextField's default:
   * `full` (fill the container). `compact` (10rem) narrows only the control
   * box; `short` (25rem) / `long` (37.5rem) cap the whole field.
   */
  width?: 'compact' | 'short' | 'long' | 'full';
  /**
   * An affordance rendered inline after the label text — the InfoTooltip help
   * icon whose bubble explains the field. Kept outside the label element so it
   * isn't part of the control's accessible name. As TextField.
   */
  labelInfo?: JSX.Element;
  /**
   * Name the input with `aria-label` instead of rendering the label element —
   * for a surrounding row (a toolbar FieldRow) that already shows the label.
   * As <Combobox>: same accessible name, no duplicate text node.
   */
  hideLabel?: boolean;
  /** `data-testid` for the input. As <Combobox>'s inputTestId. */
  inputTestId?: string;
  /**
   * Locked shut, as <Combobox>'s disabled: the list can't be opened, nothing
   * can be ticked, no tag can be removed. The tags still render in the control
   * (they wrap, so nothing is hidden) — a locked record's field stays readable
   * without needing to open (spec/ui-standards/custom-fields › value types,
   * #581).
   */
  disabled?: boolean;
  /**
   * Marks the field required: an asterisk on the label plus `aria-required`
   * on the input. As <Combobox>'s required — indication only, the gating
   * stays with the form's own confirm rule.
   */
  required?: boolean;
  class?: string;
  /**
   * Passing this switches to SERVER mode, as <Combobox>: the caller filters by
   * refetching `items` for the typed text, so the local filter is off. Picked
   * items not on the current page stay in Kobalte's collection so their tags
   * keep a label, kept out of the listbox (see serverModeOptions).
   * AsyncMultiSelect is the caller that wires this up.
   */
  onInputChange?: (value: string) => void;
  /** Called when the listbox opens or closes. */
  onOpenChange?: (open: boolean) => void;
  /** Server mode: scrolled near the end of the list — load the next page. */
  onReachEnd?: () => void;
  /** Server mode: a fetch with nothing yet to show — a Loading row. */
  loading?: boolean;
  /** Server mode: the next page is in flight — a Loading row under the list. */
  loadingMore?: boolean;
}

/*
 * Multi-select autocomplete — Kobalte Combobox with `multiple`. The many-value
 * sibling of <Combobox>: type to filter, pick several, each shows as a
 * removable tag; Backspace in the empty input removes the last tag and the
 * menu stays open so several can be added in a row (both Kobalte defaults).
 * The selection stays controlled (parent owns the array) and we own all
 * markup + CSS — the tags render inside Kobalte's Control via its
 * selection-state render prop.
 *
 * One deliberate difference from the prototype's Downshift version: picked
 * items STAY in the list, check-marked, and clicking one deselects it — that's
 * Kobalte's (standard WAI-ARIA) multi-combobox model, and removing them from
 * `options` would break its value→option resolution. The prototype dropped
 * picked items from the list instead.
 */
export const MultiSelect = <T,>(props: MultiSelectProps<T>) => {
  const [inputValue, setInputValue] = createSignal('');
  // Inside a Dialog, mount the listbox into the dialog element (top layer +
  // non-inert); outside one this is undefined and Kobalte's default <body>
  // portal is used. As <Combobox> — without it the popup renders BEHIND a
  // top-layer <dialog> and is inert.
  const portalMount = usePortalMount();
  let contentEl: HTMLElement | undefined;

  const matches = (item: T, input: string) =>
    props
      .itemToString(item)
      .toLocaleLowerCase()
      .includes(input.toLocaleLowerCase());

  const serverMode = () => props.onInputChange !== undefined;
  const keyOf = (item: T) => (props.itemToValue ?? props.itemToString)(item);
  const server = createMemo(
    () => serverModeOptions(props.items, props.selectedItems, keyOf),
    undefined,
    { equals: sameServerOptions }
  );

  // Server mode: the caller already filtered, so "no matches" is an empty
  // page once loading settles.
  const noMatches = createMemo(() =>
    serverMode()
      ? !props.loading && props.items.length === 0
      : props.items.every(item => !matches(item, inputValue()))
  );

  // Two reasons the listbox can be empty, and they must not read alike. A
  // search that matched nothing is answerable by typing something else; a list
  // with NO options was never populated, so search-shaped copy states the wrong
  // fact (as Combobox's emptyQueryMessage/noResultsMessage split). `every` is
  // vacuously true on an empty array, so one status row covers both — only the
  // copy differs.
  const emptyMessage = () =>
    props.items.length === 0 && !serverMode()
      ? t('label.no-options')
      : t('control.search.no-results-label');

  // The label element itself (text + required asterisk). A local component so
  // it renders fresh in either branch (bare, or beside labelInfo). As
  // <Combobox>.
  const Label = () => (
    <KCombobox.Label class={styles.label}>
      {props.label}
      <Show when={props.required}>
        <span class={styles.required} aria-hidden="true">
          *
        </span>
      </Show>
    </KCombobox.Label>
  );

  return (
    <KCombobox.Root<T>
      multiple
      class={props.class ? `${styles.field} ${props.class}` : styles.field}
      data-width={props.width ?? 'full'}
      data-size={props.size ?? 'default'}
      options={serverMode() ? server().options : props.items}
      optionValue={item => (props.itemToValue ?? props.itemToString)(item as T)}
      optionTextValue={item => props.itemToString(item as T)}
      optionLabel={item => props.itemToString(item as T)}
      defaultFilter={
        serverMode()
          ? item => !server().hidden.has(keyOf(item as T))
          : (item, input) => matches(item as T, input)
      }
      value={props.selectedItems}
      onChange={items => props.onChange(items)}
      disabled={props.disabled}
      onInputChange={value => {
        setInputValue(value);
        props.onInputChange?.(value);
      }}
      onOpenChange={open => props.onOpenChange?.(open)}
      allowsEmptyCollection
      // Open the listbox as soon as the field is focused/clicked, as <Combobox>
      // does. Kobalte's DEFAULT is triggerMode="input" — the popup opens only
      // once the user TYPES — so clicking the field did nothing at all and the
      // chevron was the only way in by pointer. Two sibling pickers that look
      // identical must not answer a click differently.
      triggerMode="focus"
      placeholder={
        props.selectedItems.length === 0 ? props.placeholder : undefined
      }
      itemComponent={itemProps => (
        <KCombobox.Item item={itemProps.item} class={styles.item}>
          <span class={styles.itemBody}>
            {props.renderItem
              ? props.renderItem(itemProps.item.rawValue)
              : props.itemToString(itemProps.item.rawValue)}
          </span>
          <KCombobox.ItemIndicator class={styles.itemIndicator}>
            <CheckIcon />
          </KCombobox.ItemIndicator>
        </KCombobox.Item>
      )}
    >
      {/* Typing highlights the first match, so Enter picks it. As <Combobox>. */}
      <HighlightFirstMatch<T> query={inputValue} />
      <Show
        when={props.labelInfo}
        fallback={
          <Show when={!props.hideLabel}>
            <Label />
          </Show>
        }
      >
        {/* labelInfo sits OUTSIDE the label element, as a sibling: nested in it
            its accessible name would leak into the input's (the
            name-from-label computation concatenates descendant controls). */}
        <span class={styles.labelRow}>
          <Label />
          {props.labelInfo}
        </span>
      </Show>
      <KCombobox.Control<T>
        class={styles.control}
        data-error={props.error ? '' : undefined}
      >
        {state => (
          <>
            <div class={styles.tags}>
              <For each={state.selectedOptions()}>
                {item => (
                  <span class={styles.tag}>
                    <span class={styles.tagLabel}>
                      {props.itemToString(item)}
                    </span>
                    <Show when={!props.disabled}>
                      <button
                        type="button"
                        class={styles.tagRemove}
                        aria-label={t('label.remove-item', {
                          item: props.itemToString(item),
                        })}
                        onClick={() => state.remove(item)}
                      >
                        <CloseIcon />
                      </button>
                    </Show>
                  </span>
                )}
              </For>
              <KCombobox.Input
                class={styles.input}
                data-testid={props.inputTestId}
                aria-label={props.hideLabel ? props.label : undefined}
                aria-invalid={props.error ? 'true' : undefined}
                aria-required={props.required ? 'true' : undefined}
              />
            </div>
            <KCombobox.Trigger
              class={styles.toggle}
              aria-label={t('label.toggle-options')}
            >
              <KCombobox.Icon class={styles.toggleIcon}>
                <ChevronDownIcon />
              </KCombobox.Icon>
            </KCombobox.Trigger>
          </>
        )}
      </KCombobox.Control>
      {/* The error displaces the helper text — icon + text, as <Combobox> and
          TextField. Nothing is conveyed by colour alone. */}
      <Show
        when={props.error}
        fallback={
          <Show when={props.helperText}>
            <KCombobox.Description
              class={styles.helper}
              data-field-message="helper"
            >
              {props.helperText}
            </KCombobox.Description>
          </Show>
        }
      >
        <KCombobox.Description
          class={styles.error}
          data-field-message="error"
          data-testid={props.errorTestId}
        >
          <AlertTriangleIcon class={styles.errorIcon} />
          {props.error}
        </KCombobox.Description>
      </Show>
      <KCombobox.Portal mount={portalMount?.()}>
        <KCombobox.Content
          ref={contentEl}
          class={`${styles.content} ${popupHeight.fitHeight}`}
          // Keep the popup open when a pointerdown lands inside its own content
          // — as <Combobox>. Without it, an option click inside a Dialog is
          // read as a click-outside and dismisses before the pick commits (see
          // dismissInsideGuard).
          onInteractOutside={keepPopupOpenOnInsideContent(() => contentEl)}
        >
          <Show when={props.loading}>
            <div class={styles.status}>{t('loading')}</div>
          </Show>
          <Show when={noMatches()}>
            <div class={styles.status}>{emptyMessage()}</div>
          </Show>
          <KCombobox.Listbox
            class={styles.listbox}
            data-scroll-rail=""
            onScroll={
              serverMode()
                ? event => {
                    if (isNearScrollEnd(event.currentTarget as HTMLElement))
                      props.onReachEnd?.();
                  }
                : undefined
            }
          />
          <Show when={props.loadingMore}>
            <div class={styles.status}>{t('loading')}</div>
          </Show>
        </KCombobox.Content>
      </KCombobox.Portal>
    </KCombobox.Root>
  );
};
