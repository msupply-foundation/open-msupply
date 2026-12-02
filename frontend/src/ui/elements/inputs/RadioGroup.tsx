import { createEffect, createUniqueId, For, Show, type JSX } from 'solid-js';
import { AlertTriangleIcon } from '../../icons';
import type { FocusTarget } from '../../utils/createFocusTarget';
import { radioFocusIndex } from './radioFocus';
import styles from './RadioGroup.module.css';

export interface RadioOption {
  value: string;
  label: string;
  /**
   * Optional muted description. A second line under the label in the default
   * appearance; in `card` it runs INLINE after the label, so the option reads
   * as one sentence ("Full stocktake — count every item in your store").
   */
  description?: string;
  /** `data-testid` for the description, so a test can read it on its own. */
  descriptionTestId?: string;
  disabled?: boolean;
  /**
   * `data-testid` for the radio input (locale-stable test hook,
   * e2e/TESTIDS.md).
   */
  testId?: string;
}

export interface RadioGroupProps {
  /** Group label — a <legend> for the fieldset (visually a small heading). */
  label?: string;
  /**
   * Name the group via `aria-label` instead of rendering a visible <legend> —
   * for a group whose own row or cell already names it (the store editor's
   * preference rows, where the row label IS the preference's name). The
   * accessible name is unchanged. Mirrors TextField/Select/ToggleSwitch.
   */
  hideLabel?: boolean;
  /**
   * An affordance rendered inline after the group label — the InfoTooltip help
   * icon whose bubble explains the group. It has to live INSIDE the <legend>
   * (a legend must be the fieldset's first child), so the fieldset is named by
   * an explicit `aria-labelledby` on the label text alone — otherwise the
   * icon's own name would be concatenated into the group's. As TextField.
   */
  labelInfo?: JSX.Element;
  /**
   * Marks the group required: the red asterisk after the label (TextField's
   * marker, so a group reads like the fields around it) plus `required` on
   * each radio, which is how the browser tells assistive tech a radio group
   * needs a choice. The asterisk sits outside the label text, so the group's
   * accessible name stays the label alone.
   */
  required?: boolean;
  options: RadioOption[];
  value?: string;
  onChange?: (value: string) => void;
  /** Disable the whole group (every option). */
  disabled?: boolean;
  /**
   * Puts the cursor in the group on request (ui/utils/createFocusTarget): on
   * the checked radio, or the first enabled one while nothing is checked — the
   * radio Tab lands on. Follows the value as it changes. As <Checkbox>.
   */
  focusTarget?: FocusTarget;
  /**
   * Error message — presence switches the group to the error state (the
   * unchosen rims go red, each radio `aria-invalid`) and shows the message as
   * icon + text below the options, joined to the group's description. As
   * <Checkbox>: nothing is conveyed by colour alone.
   */
  error?: string;
  /**
   * `data-testid` for the error message (locale-stable test hook,
   * e2e/TESTIDS.md). As <MultiSelect>'s errorTestId.
   */
  errorTestId?: string;
  /** Lay the options out in a row instead of the default column. */
  orientation?: 'vertical' | 'horizontal';
  /**
   * Lay the group out as one field in a row of form fields: the label as a
   * field's label (the labelInfo adding no height), the field's gap under it,
   * and a horizontal row of options an input's height tall, centred in it. A
   * row of fields then lines up, and a field shown or hidden beside the group
   * doesn't change the row's height.
   */
  fieldLayout?: boolean;
  /**
   * How each option is drawn. `plain` (default) is the bare radio beside its
   * label. `card` gives every option its own bordered box — the whole box is
   * the click target, the label goes bold with its description running inline
   * after it, and the chosen one takes a brand rim and a wash of the same
   * colour, so the selection reads from across the dialog rather than from one
   * small dot. For a short set of MUTUALLY EXCLUSIVE MODES that reshape the
   * screen (the stocktake create modal's full / filtered / blank); an ordinary
   * yes/no or a long option list stays `plain`.
   *
   * `segmented` joins the options into one bar, each a labelled segment — for
   * a SHORT set of exclusive values that all deserve to be on the surface, in
   * a row where opening a select to read two or three words costs more than
   * the width the segments take (the store editor's follow-global / on / off).
   * It takes LABELS ONLY: a `description` is not rendered, and the bar is a
   * row whatever `orientation` says. The selection fills neutral rather than
   * brand — see the CSS module for why.
   */
  appearance?: 'plain' | 'card' | 'segmented';
  /**
   * Inline-start indent, in rem — to line the options up under a sibling
   * control's text (e.g. the include-all radios sitting beneath a Combobox
   * whose leading icon insets its text).
   */
  indentRem?: number;
  class?: string;
}

/*
 * Radio group — built on the plain browser <input type="radio"> (NO headless
 * library). A radio group is the "own the simple" case: a shared `name` gives
 * the browser single-select grouping, roving arrow-key focus, and the
 * radiogroup/radio ARIA for free — nothing to buy. We draw the control
 * ourselves (`appearance: none` — brand rim + dot with a transparent gap;
 * `accent-color` painted the gap white in both schemes, see the CSS module)
 * and lay out the label beside it; the <fieldset>/<legend> carry the group
 * semantics. Matches the current app's radios.
 */
export const RadioGroup = (props: RadioGroupProps): JSX.Element => {
  // One shared name per group instance so the native radios single-select
  // together.
  const name = createUniqueId();
  const labelId = `${name}-label`;
  const errorId = `${name}-error`;
  const appearance = () => props.appearance ?? 'plain';
  const showLabel = () => Boolean(props.label) && !props.hideLabel;
  let items!: HTMLDivElement;
  // The browser checks the clicked radio before `onChange` runs. When the
  // value prop doesn't follow (a save that fails, or one still in flight),
  // Solid's `checked` binding never re-runs to undo it, so put every radio
  // back to what the value prop says: the group shows only what was accepted.
  const choose = (value: string) => {
    props.onChange?.(value);
    for (const input of items.querySelectorAll('input'))
      input.checked = input.value === props.value;
  };
  // Bind the focus target to the radio Tab would land on, and move it when the
  // value or the options change: the handle's `ref` takes a new element. The
  // radios are read in DOM order, which is the options' order once <For> has
  // rendered them (effects run after it).
  createEffect(() => {
    const target = props.focusTarget;
    const index = radioFocusIndex(props.options, props.value, props.disabled);
    const input = items.querySelectorAll('input')[index];
    if (target && input) target.ref(input);
  });
  return (
    <fieldset
      class={props.class ? `${styles.root} ${props.class}` : styles.root}
      // Name the group from the label TEXT, not the whole legend: with a
      // labelInfo present the legend also holds the tooltip's trigger button,
      // whose accessible name would otherwise be concatenated into this one.
      aria-labelledby={showLabel() ? labelId : undefined}
      aria-label={props.hideLabel ? props.label : undefined}
      aria-describedby={props.error ? errorId : undefined}
      data-error={props.error ? '' : undefined}
      data-field-layout={props.fieldLayout ? '' : undefined}
      style={
        props.indentRem
          ? { 'padding-inline-start': `${props.indentRem}rem` }
          : undefined
      }
    >
      <Show when={showLabel()}>
        <legend class={styles.groupLabel}>
          <span id={labelId}>{props.label}</span>
          <Show when={props.required}>
            <span class={styles.required} aria-hidden="true">
              *
            </span>
          </Show>
          <Show when={props.labelInfo}>
            <span class={styles.labelInfo}>{props.labelInfo}</span>
          </Show>
        </legend>
      </Show>
      <div
        ref={items}
        class={styles.items}
        data-orientation={props.orientation ?? 'vertical'}
        data-appearance={appearance()}
      >
        <For each={props.options}>
          {(option, index) => (
            <label
              class={
                appearance() === 'segmented'
                  ? `${styles.item} ${styles.segment}`
                  : styles.item
              }
              // In `segmented` the native radio is visually hidden and the
              // LABEL is the visible target, so the option's test hook rides
              // the label there — a hook on a clipped input is neither
              // clickable nor visible to a test. Elsewhere it stays on the
              // input, which is what the existing suites drive.
              data-testid={
                appearance() === 'segmented' ? option.testId : undefined
              }
              data-disabled={props.disabled || option.disabled ? '' : undefined}
            >
              <input
                type="radio"
                class={styles.input}
                name={name}
                data-testid={
                  appearance() === 'segmented' ? undefined : option.testId
                }
                value={option.value}
                checked={props.value === option.value}
                disabled={props.disabled || option.disabled}
                required={props.required}
                aria-invalid={props.error ? 'true' : undefined}
                // The label wraps the description too, so the radio is named
                // by its label text alone and described by the line under it;
                // otherwise the two run together as one name.
                aria-labelledby={
                  option.description ? `${name}-${index()}-label` : undefined
                }
                aria-describedby={
                  option.description
                    ? `${name}-${index()}-description`
                    : undefined
                }
                onChange={() => choose(option.value)}
              />
              <div class={styles.text}>
                <span class={styles.label} id={`${name}-${index()}-label`}>
                  {option.label}
                </span>
                <Show when={option.description}>
                  <span
                    id={`${name}-${index()}-description`}
                    class={styles.description}
                    data-testid={option.descriptionTestId}
                  >
                    {option.description}
                  </span>
                </Show>
              </div>
            </label>
          )}
        </For>
      </div>
      <Show when={props.error}>
        <p
          id={errorId}
          class={styles.error}
          data-field-message="error"
          data-testid={props.errorTestId}
        >
          <AlertTriangleIcon class={styles.errorIcon} />
          {props.error}
        </p>
      </Show>
    </fieldset>
  );
};
