/*
 * The rules that decide which half of a SplitButton is disabled, and why, kept
 * apart from the component so they can be tested without a DOM
 * (splitButtonState.test.ts). The component is the only caller.
 */

/** The parts of an option these rules read. */
export interface SplitOptionGate {
  disabled?: boolean | undefined;
  disabledReason?: string | undefined;
  title?: string | undefined;
}

/** The parts of the control these rules read. */
export interface SplitControlGate {
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
  disabledReason?: string | undefined;
}

/** Whether the menu lets the user pick this option. */
export const optionPickable = (option: SplitOptionGate): boolean =>
  !option.disabled && !option.disabledReason;

/**
 * The text shown under a disabled option's label: its own reason, else the
 * `title` of an option disabled without one.
 */
export const optionReason = (option: SplitOptionGate): string | undefined =>
  option.disabledReason ?? (option.disabled ? option.title : undefined);

/**
 * Both halves' state. The control's own reason (or `disabled`, or busy)
 * closes both halves. The selected option's reason closes only the main half,
 * so the caret can still pick another option. An empty string withholds
 * nothing, as on Button.
 */
export const splitButtonState = (
  control: SplitControlGate,
  selected: SplitOptionGate | undefined
): { caretInert: boolean; mainInert: boolean; reason: string | undefined } => {
  const controlReason = control.disabledReason || undefined;
  const caretInert =
    control.disabled === true ||
    control.loading === true ||
    controlReason !== undefined;
  const reason =
    controlReason ??
    (control.disabled ? undefined : selected?.disabledReason || undefined);
  return { caretInert, mainInert: caretInert || reason !== undefined, reason };
};
