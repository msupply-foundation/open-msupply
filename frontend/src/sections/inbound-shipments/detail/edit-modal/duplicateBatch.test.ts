import { describe, expect, it } from 'vitest';
import { duplicateOfBatch } from './duplicateBatch';
import type { DraftBatch } from './InboundShipmentLineEditModal';

// A saved, signed-off batch received against a PO line: 60 of the 100 packs
// the supplier shipped, every figure marked as typed.
const source: DraftBatch = {
  id: 'source',
  isNew: false,
  deleted: false,
  numberOfPacks: 60,
  packSize: 1,
  batch: 'A',
  expiryDate: '2030-01-01',
  manufactureDate: null,
  locationId: 'location',
  costPricePerPack: 5,
  sellPricePerPack: 8,
  note: 'note',
  vvmStatusId: null,
  status: 'PASSED',
  savedStatus: 'PASSED',
  donorId: null,
  donorName: null,
  shippedNumberOfPacks: 100,
  shippedPackSize: 1,
  volumePerPack: 0.2,
  manufacturerId: null,
  manufacturerName: null,
  itemVariantId: null,
  variantEdited: false,
  campaignId: null,
  campaignName: null,
  programId: null,
  costOverridden: true,
  sellOverridden: true,
  volumeOverridden: true,
};

describe('duplicateOfBatch', () => {
  it('OMS-REG-REPL-09.53: reports nothing shipped on the copy, as Add batch does', () => {
    const copy = duplicateOfBatch(source, 'copy');
    expect(copy.shippedNumberOfPacks).toBeUndefined();
    expect(copy.shippedPackSize).toBeUndefined();
  });

  it("OMS-REG-REPL-09.46: starts a new batch with the source's figures, none of them typed", () => {
    const copy = duplicateOfBatch(source, 'copy');
    expect(copy).toMatchObject({
      id: 'copy',
      isNew: true,
      numberOfPacks: 60,
      packSize: 1,
      batch: 'A',
      expiryDate: '2030-01-01',
      costPricePerPack: 5,
      sellPricePerPack: 8,
      volumePerPack: 0.2,
      costOverridden: false,
      sellOverridden: false,
      volumeOverridden: false,
      duplicatedFrom: {
        packSize: 1,
        costPricePerPack: 5,
        sellPricePerPack: 8,
        volumePerPack: 0.2,
      },
    });
  });

  it("OMS-FUN-ISE-001.13: starts Pending whatever the source's sign-off", () => {
    const copy = duplicateOfBatch(source, 'copy');
    expect(copy.status).toBeNull();
    expect(copy.savedStatus).toBeNull();
  });

  it('leaves the source as it was', () => {
    const before = structuredClone(source);
    duplicateOfBatch(source, 'copy');
    expect(source).toEqual(before);
  });
});
