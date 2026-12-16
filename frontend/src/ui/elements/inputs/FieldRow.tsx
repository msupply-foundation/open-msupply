import { Show, type JSX } from 'solid-js';
import styles from './FieldRow.module.css';

export interface FieldRowProps {
  /**
   * The field label, shown inline-start (bold), aligned against the control on
   * the right.
   */
  label: JSX.Element;
  /** The control (a Combobox, TextField, etc.), taking the inline-end space. */
  children: JSX.Element;
  /**
   * Label column width. `fixed` (default) reserves a 6rem minimum so labels
   * line up across stacked sibling rows in a form. `auto` reserves nothing —
   * the label takes its natural width and the control sits right after it —
   * for a lone row with no siblings to align to (e.g. a card header field).
   * `fill` gives the label the free space and the value only its own width —
   * for a read-only figure (a short number) in a narrow panel, where the
   * control column's working minimum would otherwise wrap a long label.
   */
  labelWidth?: 'fixed' | 'auto' | 'fill';
  /**
   * Marks the field required — the asterisk goes on THIS row's label, since the
   * wrapped control hides its own (see the note below). Indication only: the
   * gating stays with the form's own confirm rule.
   */
  required?: boolean;
  /**
   * How the label sits against the control. `center` (default) is right for a
   * single-line control, where the box IS one line. `first-line` aligns the
   * label to the control's FIRST LINE of text — for a multi-line control (a
   * TextArea), against which a centred label floats in the middle of an empty
   * box and reads as unattached to it.
   */
  align?: 'center' | 'first-line';
  /**
   * The children are a never-editable VALUE, not a control: plain text in the
   * control column, no input chrome (spec/ui-standards/detail-views § never-
   * editable fields). The caller shows a dash for an empty value.
   */
  readOnly?: boolean;
  /**
   * Where a read-only value sits in its column: `start` (default) reads as a
   * fact beside its label; `end` lines a figure up with the numeric inputs
   * above and below it in a dense editor.
   */
  valueAlign?: 'start' | 'end';
  /** A test id on the read-only value. */
  valueTestId?: string;
  class?: string;
}

/*
 * An inline label + control row — bold label on the inline-start, the control
 * filling the inline-end — the current app's compact form layout inside a
 * dialog/panel (e.g. the stocktake create form's "Master list:" / "Location:"
 * rows). Hand-rolled layout only; the control it wraps owns its own look.
 * Pairs with InsetPanel.
 *
 * NB: the wrapped control should NOT render its own visible label (this row is
 * the label); pass an accessible name to the control another way (e.g.
 * aria-label) for a11y.
 */
export const FieldRow = (props: FieldRowProps): JSX.Element => (
  <div
    class={props.class ? `${styles.row} ${props.class}` : styles.row}
    data-label-width={props.labelWidth ?? 'fixed'}
    data-align={props.align ?? 'center'}
  >
    <span class={styles.label}>
      {props.label}
      <Show when={props.required}>
        <span class={styles.required} aria-hidden="true">
          *
        </span>
      </Show>
    </span>
    <div class={styles.control}>
      <Show when={props.readOnly} fallback={props.children}>
        <span
          class={styles.value}
          data-align={props.valueAlign ?? 'start'}
          data-testid={props.valueTestId}
        >
          {props.children}
        </span>
      </Show>
    </div>
  </div>
);
