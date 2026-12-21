/*
 * The rule for a table's Save as default for all stores, kept apart from
 * createTableConfig so it can be tested without a store context
 * (globalDefaultGate.test.ts).
 *
 * On the central server it is offered to everyone; without the central-data
 * permission it stays in the menu, disabled, with the reason beside it
 * (ui-standards › tables, validation § permission gating). Off the central
 * server it isn't offered at all, since a remote site can't hold the shared
 * default whoever is signed in.
 */
export interface GlobalDefaultGate {
  /** Whether the control is in the menu at all. */
  offered: boolean;
  /** Why the offered control is disabled, or undefined when it can be used. */
  reason: string | undefined;
  /** Whether the save can be used: offered, with no reason. */
  canSave: boolean;
}

export const globalDefaultGate = (
  isCentralServer: boolean,
  centralDataReason: string | undefined
): GlobalDefaultGate => {
  const reason = isCentralServer ? centralDataReason : undefined;
  return {
    offered: isCentralServer,
    reason,
    canSave: isCentralServer && reason === undefined,
  };
};
