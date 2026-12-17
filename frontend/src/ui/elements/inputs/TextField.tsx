import { children, createUniqueId, Show, splitProps, type JSX } from 'solid-js';
import { AlertTriangleIcon } from '../../icons';
import styles from './TextField.module.css';

export interface TextFieldProps extends Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  'size'
> {
  label: string;
  /** Shown below the field when there's no error. */
  helperText?: string;
  /** Error message — presence switches the field to the error state. */
  error?: string;
  /**
   * The error STATE without a message of its own — for one half of a composite
   * field (an age's years and months, a range's two ends) whose single message
   * a FieldShell carries beneath the pair. Sets the border and `aria-invalid`;
   * the message line is `error`'s alone.
   */
  invalid?: boolean;
  /**
   * Advisory warning shown below the field when there's no error — the error
   * line's icon + text anatomy in the warning colour, with none of the error
   * semantics (no aria-invalid, border unchanged; an error displaces it). For
   * a caution about the conditions around the value, not the value itself —
   * PasswordField feeds its caps-lock notice through here.
   */
  warning?: string;
  /**
   * `data-testid` for the error message (locale-stable test hook,
   * e2e/TESTIDS.md) — e.g. the line-edit modal's per-line errors.
   */
  errorTestId?: string;
  /** `data-testid` for the warning message (e2e/TESTIDS.md). */
  warningTestId?: string;
  required?: boolean;
  /** Spec: 2.5rem (40px) default, 2.25rem (36px) small. `large` keeps the
   * default height and raises the input text to 16px (`--text-md`) — the
   * emphasis variant for a record's headline field (a tender's description). */
  size?: 'default' | 'small' | 'large';
  /**
   * Max-width CAP — opt-in. The default is `full` (fill the container), which
   * is what a field in a form column, a dialog, a header cluster or a table
   * cell wants; name a cap only when the DATA is short, or when the container
   * is unbounded (a full-width settings page) and an unclamped field would
   * sprawl. compact 10rem (numbers/money/codes; caps only the input box, while
   * the label and helper/error text wrap at the short cap), short 25rem, long
   * 37.5rem (names). Same vocabulary, same meaning, on every input.
   */
  width?: 'compact' | 'short' | 'long' | 'full';
  /**
   * Visually hide the label (kept for a11y) — for use inside a FieldRow that
   * shows it.
   */
  hideLabel?: boolean;
  /**
   * An affordance rendered inline after the label text — the InfoTooltip help
   * icon whose bubble explains the field (e.g. the currency rate). Kept beside
   * the label rather than in the field frame so it isn't part of the input's
   * accessible name. Ignored under `hideLabel` (no label is rendered).
   */
  labelInfo?: JSX.Element;
  /**
   * Short text rendered inside the field frame before/after the input — a
   * currency symbol, a unit ("%", "packs"). Decorative (aria-hidden): the
   * label must carry the meaning. With an adornment present the border box
   * moves to a focus-within wrapper; without one the DOM/styling is unchanged.
   * The start one may also be an icon (SearchField's magnifier), sized to the
   * field's text.
   */
  startAdornment?: JSX.Element;
  endAdornment?: string;
  /**
   * An *interactive* control at the inline-end inside the field frame — a real
   * focusable button, unlike the decorative (aria-hidden) `endAdornment`. The
   * same end icon-button affordance as Combobox's clear button (ui-standards
   * sanctions a trailing icon-button in a text field). Its presence moves the
   * border box to the focus-within wrapper, exactly like the adornments. Used
   * by PasswordField for its show/hide toggle.
   */
  endAction?: JSX.Element;
}

/*
 * Text input — the company design spec (plain HTML <input>, no library):
 *   height 2.5rem / 2.25rem small · 0.75rem h-padding · 1px token border,
 *   TMF-orange on focus · 0.375rem radius · 3px orange focus glow ·
 *   0.875rem text, 0.875rem/500 label · max-width 25rem short / 37.5rem long.
 * Everything is rem/em so it scales with the root font-size; every colour is a
 * token (the error focus glow is --focus-ring-error, added to the theme
 * contract alongside --focus-ring). Solid port of the RnD prototype's
 * TextField. Label/message are wired up via id/for + aria-describedby, and the
 * error state sets aria-invalid — nothing here is conveyed by colour alone
 * (asterisk for required, icon + text for error).
 */
export const TextField = (props: TextFieldProps) => {
  const [local, rest] = splitProps(props, [
    'label',
    'helperText',
    'error',
    'invalid',
    'warning',
    'warningTestId',
    'errorTestId',
    'required',
    'size',
    'width',
    'hideLabel',
    'labelInfo',
    'startAdornment',
    'endAdornment',
    'endAction',
    'id',
    'class',
  ]);
  const autoId = createUniqueId();
  const inputId = () => local.id ?? autoId;
  const messageId = () => `${inputId()}-message`;
  const inError = () => local.invalid || Boolean(local.error);
  // The two slots that may hold elements, resolved once: a JSX prop is a
  // getter that builds new nodes on every read, and each is read more than
  // once below. Resolving also leaves out the wrapping span of a slot whose
  // content renders nothing (SearchField's clear button while the box is
  // empty). data-adorned stays keyed on whether a slot was passed, so a field
  // whose end action comes and goes as the user types keeps one frame.
  const startAdornment = children(() => local.startAdornment);
  const endAction = children(() => local.endAction);

  // The <label for> itself (text + required asterisk). A local component so it
  // renders fresh in either branch (bare, or beside labelInfo) — reusing one
  // JSX node across both would try to mount it in two places.
  const Label = () => (
    <label class={styles.label} for={inputId()}>
      {local.label}
      <Show when={local.required}>
        <span class={styles.required} aria-hidden="true">
          *
        </span>
      </Show>
    </label>
  );

  return (
    <div
      class={local.class ? `${styles.field} ${local.class}` : styles.field}
      data-width={local.width ?? 'full'}
      data-size={local.size ?? 'default'}
    >
      {/* hideLabel names the input via aria-label INSTEAD of rendering a
          visually-hidden <label>: the accessible name is identical, but no
          duplicate text node exists beside the visible label the surrounding
          layout (a FieldRow) already shows — a hidden twin trips strict
          text-locator matches in the shared e2e suites. */}
      <Show when={!local.hideLabel}>
        <Show when={local.labelInfo} fallback={<Label />}>
          {/* labelInfo sits OUTSIDE the <label for>, as a sibling: nested in
              the label its accessible name would leak into the input's (the
              name-from-label computation concatenates descendant controls). */}
          <span class={styles.labelRow}>
            <Label />
            {local.labelInfo}
          </span>
        </Show>
      </Show>
      <div
        class={styles.inputWrap}
        data-adorned={
          local.startAdornment || local.endAdornment || local.endAction
            ? ''
            : undefined
        }
        data-size={local.size ?? 'default'}
        data-error={inError() ? '' : undefined}
      >
        <Show when={startAdornment()}>
          <span class={styles.adornment} aria-hidden="true">
            {startAdornment()}
          </span>
        </Show>
        <input
          id={inputId()}
          class={styles.input}
          data-size={local.size ?? 'default'}
          data-error={inError() ? '' : undefined}
          required={local.required}
          aria-label={local.hideLabel ? local.label : undefined}
          aria-invalid={inError() ? 'true' : undefined}
          aria-describedby={
            local.error || local.warning || local.helperText
              ? messageId()
              : undefined
          }
          {...rest}
        />
        <Show when={local.endAdornment}>
          <span class={styles.adornment} aria-hidden="true">
            {local.endAdornment}
          </span>
        </Show>
        <Show when={endAction()}>
          <span class={styles.endAction}>{endAction()}</span>
        </Show>
      </div>
      <Show
        when={local.error}
        fallback={
          <Show
            when={local.warning}
            fallback={
              <Show when={local.helperText}>
                <p
                  id={messageId()}
                  class={styles.helper}
                  data-field-message="helper"
                >
                  {local.helperText}
                </p>
              </Show>
            }
          >
            {/* role="status": the warning appears while the user is typing
                (the caps-lock notice), so it's announced politely rather than
                relying on them to glance down mid-entry. */}
            <p
              id={messageId()}
              class={styles.warning}
              data-field-message="warning"
              role="status"
              data-testid={local.warningTestId}
            >
              <AlertTriangleIcon class={styles.messageIcon} />
              {local.warning}
            </p>
          </Show>
        }
      >
        <p
          id={messageId()}
          class={styles.error}
          data-field-message="error"
          data-testid={local.errorTestId}
        >
          <AlertTriangleIcon class={styles.messageIcon} />
          {local.error}
        </p>
      </Show>
    </div>
  );
};
