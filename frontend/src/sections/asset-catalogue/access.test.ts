import { describe, expect, it } from 'vitest';
import { CATALOGUE_WRITE, REASON_WRITE, missingFor, reasonFor } from './access';

// Anchors: spec/asset-catalogue/cases — OMS-REG-CAT-09.12–.14 and
// OMS-REG-CAT-03.30–.32, the permission mirror. Each write needs two
// permissions; the mirror names what is missing, in the wire's spelling, and
// picks the reason: the central-data one when that is all that's missing, the
// area's otherwise. (That the affordance is then disabled with its reason is
// the e2e suite's.)

const holding =
  (...held: string[]) =>
  (permission: string) =>
    held.includes(permission);

describe('OMS-REG-CAT-09.12 / .13 / .14 — catalogue writes need the catalogue-item change AND the central-data permission', () => {
  it('both held: nothing missing', () => {
    expect(
      missingFor(
        CATALOGUE_WRITE,
        holding('ASSET_CATALOGUE_ITEM_MUTATE', 'EDIT_CENTRAL_DATA')
      )
    ).toEqual([]);
  });
  it('catalogue-item change alone: the central-data permission is missing', () => {
    expect(
      missingFor(CATALOGUE_WRITE, holding('ASSET_CATALOGUE_ITEM_MUTATE'))
    ).toEqual(['EditCentralData']);
  });
  it('asset read alone: both are missing', () => {
    expect(missingFor(CATALOGUE_WRITE, holding('ASSET_QUERY'))).toEqual([
      'AssetCatalogueItemMutate',
      'EditCentralData',
    ]);
  });
});

describe('OMS-REG-CAT-03.30 / .31 / .32 — reason writes need the asset change AND the central-data permission', () => {
  it('asset change alone: the central-data permission is missing', () => {
    expect(missingFor(REASON_WRITE, holding('ASSET_MUTATE'))).toEqual([
      'EditCentralData',
    ]);
  });
  it('the catalogue-item change permission does not stand in for asset change', () => {
    expect(
      missingFor(
        REASON_WRITE,
        holding('ASSET_CATALOGUE_ITEM_MUTATE', 'EDIT_CENTRAL_DATA')
      )
    ).toEqual(['AssetMutate']);
  });
});

describe('OMS-REG-CAT-09.12 / OMS-REG-CAT-03.30 — the reason names what is missing', () => {
  it('only the central-data permission missing: the central-data reason', () => {
    expect(
      reasonFor(CATALOGUE_WRITE, holding('ASSET_CATALOGUE_ITEM_MUTATE'))
    ).toBe('central');
    expect(reasonFor(REASON_WRITE, holding('ASSET_MUTATE'))).toBe('central');
  });
  it("the area's own permission missing: the area's reason", () => {
    expect(reasonFor(CATALOGUE_WRITE, holding('ASSET_QUERY'))).toBe('area');
    expect(reasonFor(CATALOGUE_WRITE, holding('EDIT_CENTRAL_DATA'))).toBe(
      'area'
    );
    expect(
      reasonFor(
        REASON_WRITE,
        holding('ASSET_CATALOGUE_ITEM_MUTATE', 'EDIT_CENTRAL_DATA')
      )
    ).toBe('area');
  });
  it('both held: no reason', () => {
    expect(
      reasonFor(
        CATALOGUE_WRITE,
        holding('ASSET_CATALOGUE_ITEM_MUTATE', 'EDIT_CENTRAL_DATA')
      )
    ).toBeUndefined();
  });
});
