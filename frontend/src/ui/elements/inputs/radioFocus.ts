/**
 * Which radio a group's focus target binds to: the checked one, as Tab lands
 * on it; or, with nothing checked (or the checked one disabled), the first
 * enabled one, as Tab does then. -1 when every radio is disabled — there is
 * nothing a focus request could land on.
 */
export const radioFocusIndex = (
  options: readonly { value: string; disabled?: boolean }[],
  value: string | undefined,
  groupDisabled = false
): number => {
  if (groupDisabled) return -1;
  const checked = options.findIndex(o => o.value === value && !o.disabled);
  return checked >= 0 ? checked : options.findIndex(o => !o.disabled);
};
