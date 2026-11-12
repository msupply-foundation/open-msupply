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
 * (ui-standards/controls § blocked affordances). Rendered by Button and
 * IconButton for their `disabledReason` prop; not meant to be composed by hand.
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
    <InfoTooltip
      text={props.text}
      label={props.text}
      triggerTestId={props.testId}
    />
  </>
);
