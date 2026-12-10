/*
 * What Select hands Kobalte as its `value`. Kobalte reads `undefined` as
 * "uncontrolled" and `null` as "controlled, nothing selected".
 *
 * A caller that binds `value` owns the selection, so when its bound value goes
 * back to empty (a reset, a cleared pick) Kobalte must get null. Handed
 * undefined instead, Kobalte turns uncontrolled and keeps showing its own last
 * pick. Choosing that option again then toggles it off rather than reporting a
 * change, so the user has to choose it a third time (#3115). Only a select
 * whose caller passes no `value` at all is left uncontrolled.
 *
 * A bound value that matches no option is also null: nothing is shown chosen.
 */
export const kobalteValue = <O extends { value: string }>(
  options: readonly O[],
  value: string | undefined,
  bound: boolean
): O | null | undefined =>
  value === undefined
    ? bound
      ? null
      : undefined
    : (options.find(o => o.value === value) ?? null);
