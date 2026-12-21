import { Show, type JSX } from 'solid-js';
import { t } from '../../../intl';
import styles from './PropertyList.module.css';

/*
 * PropertyList — read-only facts as ruled rows, label beside value, for the
 * grouped-panels detail layout (a shaded page, one DetailCard panel per group
 * of fields).
 *
 * Why not the library's options:
 * - LabelledValue stacks the label over the value, and a grid of those leaves
 *   every pair floating in white space: nothing lines the pairs up.
 * - DetailRow puts the value in a disabled text field, the input-chrome look
 *   spec/items D67 moved the item page away from.
 *
 * Each fact is one row with a hairline between rows, the label in a fixed
 * column on the inline-start and the value beside it. A <dl>, because that is
 * what label/value pairs are, and it gives assistive tech the pairing.
 *
 * Brought over from the Configure prototype (#3326); see UI_ELEMENTS.md.
 */

/**
 * `columns={2}` sets the rows two-up when the panel is wide enough (and one-up
 * when it is not), for a panel of many short facts.
 */
export const PropertyList = (props: {
  columns?: 1 | 2;
  /** Values are inputs: rows centre on the control instead of the text
   *  baseline. */
  editing?: boolean;
  children: JSX.Element;
}) => (
  <dl
    class={styles.propertyList}
    data-property-list=""
    data-columns={props.columns ?? 1}
    data-editing={props.editing ? '' : undefined}
  >
    {props.children}
  </dl>
);

export const Property = (props: {
  label: string;
  /**
   * The value before an edit that is kept but not yet saved. Set, the row is
   * marked as changed and shows what it was, so the user can check their
   * edits in place before saving them.
   */
  was?: string;
  testId?: string;
  children: JSX.Element;
}) => (
  <div
    class={styles.property}
    data-property=""
    data-changed={props.was !== undefined ? '' : undefined}
    data-testid={props.testId}
  >
    <dt class={styles.propertyLabel}>{props.label}</dt>
    <dd class={styles.propertyValue} data-property-value="">
      {props.children}
      <Show when={props.was !== undefined}>
        <span class={styles.was}>
          {t('label.was-value', { value: props.was ?? '' })}
        </span>
      </Show>
    </dd>
  </div>
);

/** The muted marker for a field with no value: "Not set" unless told. */
export const Unset = (props: { children?: string }) => (
  <span class={styles.unset}>{props.children ?? t('label.not-set')}</span>
);
