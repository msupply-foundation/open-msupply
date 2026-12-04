import type { DraftBatch } from './InboundShipmentLineEditModal';

/**
 * The batch _Duplicate batch_ makes from `source`. It starts with its source's
 * figures, and nothing on it counts as typed yet: a saved source marks every
 * figure overridden, and a copy of those flags would leave a transfer's
 * read-only cost at the source's pack size for good (OMS-REG-REPL-09.46).
 *
 * A new batch, so it starts Pending whatever its source holds
 * (OMS-FUN-ISE-001.13), and with nothing reported shipped, as _Add batch_
 * does: what the supplier shipped is already on the source, and a copy would
 * count it twice (OMS-REG-REPL-09.53).
 */
export const duplicateOfBatch = (
  source: DraftBatch,
  id: string
): DraftBatch => ({
  ...source,
  id,
  isNew: true,
  status: null,
  savedStatus: null,
  shippedNumberOfPacks: undefined,
  shippedPackSize: undefined,
  costOverridden: false,
  sellOverridden: false,
  volumeOverridden: false,
  duplicatedFrom: {
    packSize: source.packSize,
    costPricePerPack: source.costPricePerPack,
    sellPricePerPack: source.sellPricePerPack,
    volumePerPack: source.volumePerPack,
  },
});
