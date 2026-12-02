import { Show, type JSX } from 'solid-js';
import styles from './DisabledReason.module.css';
import { InfoTooltip } from './InfoTooltip';

export interface DisabledReasonProps {
  /** Id of the hidden description, for the control's `aria-describedby`. */
  id: string;
  /** Why the control is disabled — for a permission, the one it lacks. */
  text: string;
  /** Test id for the info trigger: `<control-testid>-disabled-reason`. */
  testId?: string | undefined;
}

/*
 * DisabledReason — the reason a control is disabled, shown beside it
 * (ui-standards/controls § blocked affordances). Rendered by Button,
 * IconButton and SplitButton for their `disabledReason` prop, through
 * WithDisabledReason below. Compose it by hand only for a control that can't
 * be one of those (a raw menu button, as in TableSettings): give the control
 * `aria-describedby` pointing at `id`, and treat an empty reason as none.
 *
 * Two halves, because a disabled <button> can't carry either itself:
 *   - an InfoTooltip, which opens on tap and focus as well as hover, so the
 *     reason reads on a tablet. A native `title` never shows there, and a
 *     disabled button gets no pointer events to hang one on anyway.
 *   - a hidden copy of the text that the control points at with
 *     `aria-describedby`, so a screen reader landing on the disabled control
 *     hears why without finding the icon first.
 */
export const DisabledReason = (props: DisabledReasonProps) => (
  <>
    <span id={props.id} hidden>
      {props.text}
    </span>
    {/* The mark keeps InfoTooltip's own name ("More information"), not the
        reason: naming it with the reason too made a screen reader reading
        down the page say the reason twice in a row. It is DESCRIBED by the
        same hidden copy as the control, though: a disabled control is
        skipped when tabbing, so for a keyboard user the mark is the only
        stop, and it must speak the reason ("More information, button, You
        don't have permission to …"). */}
    <InfoTooltip
      text={props.text}
      describedBy={props.id}
      triggerTestId={props.testId}
      triggerClass={styles.mark}
    />
  </>
);

export interface WithDisabledReasonProps {
  /**
   * Whether the caller passed `disabledReason` at all — `'disabledReason' in
   * props`. Must not change over the control's life (see below).
   */
  wrapped: boolean;
  /** Id of the hidden description, named by `aria-describedby`. */
  id: string;
  /** The current reason; nothing beside the control while undefined. */
  reason: string | undefined;
  /** The control's own test id; the mark gets `<testId>-disabled-reason`. */
  testId?: string | undefined;
  /** The control, already built — it is placed once, never re-created. */
  control: JSX.Element;
}

/*
 * The control and its reason's info mark as ONE item — the shape Button,
 * IconButton and SplitButton share for their `disabledReason`, so the three
 * stay in step.
 *
 * A caller that passes `disabledReason` at all — even as undefined, while the
 * permission is held — gets the control and its mark wrapped together, so the
 * mark sits beside the control in a column (the side panel's record actions)
 * and a page header doesn't measure it as a wrapped action. `wrapped` is fixed
 * for the control's life, not tied to the reason's current value: the wrapper
 * never comes or goes, so the control stays the same node and keeps focus when
 * the reason toggles. A caller that never passes it gets the bare control, and
 * its layout is unchanged.
 */
export const WithDisabledReason = (props: WithDisabledReasonProps) => (
  <Show when={props.wrapped} fallback={props.control}>
    <span class={styles.control} data-reason-control>
      {props.control}
      <Show when={props.reason}>
        {text => (
          <DisabledReason
            id={props.id}
            text={text()}
            testId={
              props.testId ? `${props.testId}-disabled-reason` : undefined
            }
          />
        )}
      </Show>
    </span>
  </Show>
);
