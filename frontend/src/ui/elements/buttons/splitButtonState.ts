/*
 * Which half of a SplitButton is disabled, and why, kept apart from the
 * component so it can be tested without a DOM (splitButtonState.test.ts). The
 * component is the only caller.
 *
 * As on Button, a reason is read only while its control or option is
 * `disabled`, and not while busy (kdd/disabled-reason).
 */

/** The parts of an option these rules read. */
export interface SplitOptionGate {
  disabled?: boolean | undefined;
  disabledReason?: string | undefined;
}

/** The parts of the control these rules read. */
export interface SplitControlGate {
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
  disabledReason?: string | undefined;
}

/**
 * Both halves' state. The control's own `disabled` (or busy) closes both
 * halves, with the control's reason. A disabled selected option closes only
 * the main half, with that option's reason, so the caret can still pick
 * another option: a create menu whose first entry the user may not use
 * (validation § permission gating). An empty string is no reason.
 */
export const splitButtonState = (
  control: SplitControlGate,
  selected: SplitOptionGate | undefined
): { caretInert: boolean; mainInert: boolean; reason: string | undefined } => {
  const caretInert = control.disabled === true || control.loading === true;
  const selectedBlocked = selected?.disabled === true;
  const reason = control.loading
    ? undefined
    : control.disabled
      ? control.disabledReason || undefined
      : selectedBlocked
        ? selected?.disabledReason || undefined
        : undefined;
  return { caretInert, mainInert: caretInert || selectedBlocked, reason };
};
