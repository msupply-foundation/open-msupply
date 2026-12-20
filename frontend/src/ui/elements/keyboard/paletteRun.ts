/*
 * Running a palette row (spec/keyboard KB-P5, KB-P6), apart from the view so
 * it can be tested without a DOM.
 *
 * An unavailable row (one with a `disabledReason`) runs nothing and leaves the
 * palette open, so the user can read why and pick something else. Any other
 * row closes the palette FIRST, then runs: an action that opens a dialog or
 * navigates must not do so underneath a palette that is still up.
 */
export const runPaletteEntry = (
  entry: { disabledReason?: string | undefined; run: () => void } | undefined,
  onClose: () => void
): void => {
  if (!entry || entry.disabledReason) return;
  onClose();
  entry.run();
};
