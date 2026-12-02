// The table-settings popover's "Save as default for all stores" control
// (ui-standards/tables.md): offered only when the host passes the save, and
// then disabled with its reason beside it when the user can't use it. An
// empty reason counts as none, as it does for Button, so the control is never
// disabled with no reason shown.

export interface SaveDefaultControl {
  /** Disabled while a save runs, or when there's a reason. */
  disabled: boolean;
  /** The reason to show beside it (and describe it by), if any. */
  reason: string | undefined;
}

export const saveDefaultControl = (
  reason: string | undefined,
  saving: boolean
): SaveDefaultControl => {
  const shown = reason || undefined;
  return { disabled: saving || shown !== undefined, reason: shown };
};
