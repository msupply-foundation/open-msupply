import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  InsertCentralItemResult,
  UpdateCentralItemResult,
} from './items.generated';
import {
  addItemInput,
  canAddItem,
  canSaveDetails,
  changesSomething,
  detailsDraft,
  detailsInput,
  insertItemOutcome,
  listVariables,
  newAddItemDraft,
  packagingDraft,
  packagingInput,
  placeInCard,
  unitOptions,
  updateItemOutcome,
  wireFilter,
  DETAILS_FIELDS,
  PACKAGING_FIELDS,
  type CentralItem,
  type UnitOption,
} from './itemEditor';

const amoxicillin: CentralItem = {
  id: 'item-1',
  code: 'AMX250',
  name: 'Amoxicillin 250mg',
  type: 'STOCK',
  isActive: true,
  unitId: 'unit-tab',
  unit: { id: 'unit-tab', name: 'Tablet' },
  defaultPackSize: 100,
  venCategory: 'NOT_ASSIGNED',
  strength: '250mg',
  isVaccine: false,
  vaccineDoses: 0,
  volumePerPack: 0.5,
  restrictedLocationTypeId: null,
  universalCode: null,
  categories: [],
  warnings: [],
  directions: [],
};

const measlesVaccine: CentralItem = {
  ...amoxicillin,
  id: 'item-2',
  code: 'MR10',
  name: 'Measles rubella vaccine',
  isVaccine: true,
  vaccineDoses: 10,
};

const insertResult = (
  insertItem: InsertCentralItemResult['centralServer']['item']['insertItem']
): GraphqlResult<InsertCentralItemResult> => ({
  kind: 'success',
  data: { centralServer: { item: { insertItem } } },
});
const updateResult = (
  updateItem: UpdateCentralItemResult['centralServer']['item']['updateItem']
): GraphqlResult<UpdateCentralItemResult> => ({
  kind: 'success',
  data: { centralServer: { item: { updateItem } } },
});
const rejectedUpdate = (typename: string) =>
  updateItemOutcome(
    updateResult({
      __typename: 'CentralItemError',
      // The union's member typenames, as the server sends them.
      error: { __typename: typename, description: 'server says no' } as never,
    })
  );

describe('the list', () => {
  it('asks for every item, active or not, when no chip is set', () => {
    expect(wireFilter({ codeOrName: null })).toEqual({});
  });

  it('searches by code or name, ignoring a blank search', () => {
    expect(wireFilter({ codeOrName: ' amox ' })).toEqual({
      codeOrName: 'amox',
    });
    expect(wireFilter({ codeOrName: '   ' })).toEqual({});
  });

  it('narrows by type and by active or inactive', () => {
    expect(wireFilter({ type: 'SERVICE', status: 'inactive' })).toEqual({
      type: 'SERVICE',
      isActive: false,
    });
    expect(wireFilter({ status: 'active' })).toEqual({ isActive: true });
  });

  it('pages and sorts on the server', () => {
    expect(
      listVariables('store-1', {
        filter: { codeOrName: 'mr' },
        sort: { key: 'name', desc: true },
        offset: 50,
        first: 25,
      })
    ).toEqual({
      storeId: 'store-1',
      page: { first: 25, offset: 50 },
      filter: { codeOrName: 'mr' },
      sort: { key: 'name', desc: true },
    });
  });

  it('offers active units in their order, and an item its own inactive unit', () => {
    const units: UnitOption[] = [
      { id: 'b', name: 'Bottle', index: 2, isActive: true },
      { id: 'a', name: 'Ampoule', index: 1, isActive: true },
      { id: 'x', name: 'Box', index: 3, isActive: false },
    ];
    expect(unitOptions(units).map(unit => unit.id)).toEqual(['a', 'b']);
    expect(unitOptions(units, 'x').map(unit => unit.id)).toEqual([
      'a',
      'b',
      'x',
    ]);
  });
});

describe('adding an item', () => {
  it('needs a code, a name and a pack size', () => {
    const draft = newAddItemDraft('new');
    expect(canAddItem(draft)).toBe(false);
    expect(canAddItem({ ...draft, code: 'A', name: ' ' })).toBe(false);
    expect(canAddItem({ ...draft, code: 'A', name: 'Aspirin' })).toBe(true);
    expect(
      canAddItem({
        ...draft,
        code: 'A',
        name: 'Aspirin',
        defaultPackSize: undefined,
      })
    ).toBe(false);
  });

  it('sends the trimmed code and name, unit, type and pack size', () => {
    expect(
      addItemInput({
        id: 'new',
        code: ' ASP ',
        name: ' Aspirin ',
        unitId: 'unit-tab',
        type: 'NON_STOCK',
        defaultPackSize: 20,
      })
    ).toEqual({
      id: 'new',
      code: 'ASP',
      name: 'Aspirin',
      unitId: 'unit-tab',
      type: 'NON_STOCK',
      defaultPackSize: 20,
    });
  });

  it('starts as a stock item with a pack size of 1 and no unit', () => {
    expect(newAddItemDraft('new')).toMatchObject({
      type: 'STOCK',
      defaultPackSize: 1,
      unitId: null,
    });
  });
});

describe('the Details card', () => {
  it('sends nothing but the id when nothing changed', () => {
    const input = detailsInput(amoxicillin, detailsDraft(amoxicillin));
    expect(input).toEqual({ id: 'item-1' });
    expect(changesSomething(input)).toBe(false);
  });

  it('sends only the fields that changed', () => {
    expect(
      detailsInput(amoxicillin, {
        ...detailsDraft(amoxicillin),
        name: ' Amoxicillin 250mg caps ',
      })
    ).toEqual({ id: 'item-1', name: 'Amoxicillin 250mg caps' });
  });

  it('changes or clears the unit', () => {
    expect(
      detailsInput(amoxicillin, { ...detailsDraft(amoxicillin), unitId: 'u2' })
    ).toEqual({ id: 'item-1', unitId: { value: 'u2' } });
    expect(
      detailsInput(amoxicillin, { ...detailsDraft(amoxicillin), unitId: null })
    ).toEqual({ id: 'item-1', unitId: { value: null } });
  });

  it('makes an item inactive', () => {
    expect(
      detailsInput(amoxicillin, {
        ...detailsDraft(amoxicillin),
        isActive: false,
      })
    ).toEqual({ id: 'item-1', isActive: false });
  });

  it('needs a code and a name', () => {
    expect(canSaveDetails(detailsDraft(amoxicillin))).toBe(true);
    expect(canSaveDetails({ ...detailsDraft(amoxicillin), code: '  ' })).toBe(
      false
    );
  });
});

describe('the Packaging & storage card', () => {
  it('sends nothing but the id when nothing changed', () => {
    expect(packagingInput(amoxicillin, packagingDraft(amoxicillin))).toEqual({
      id: 'item-1',
    });
    expect(
      packagingInput(measlesVaccine, packagingDraft(measlesVaccine))
    ).toEqual({ id: 'item-2' });
  });

  it('clears a text field left blank, and sets the location type', () => {
    expect(
      packagingInput(amoxicillin, {
        ...packagingDraft(amoxicillin),
        strength: ' ',
        universalCode: 'GS1-123',
        restrictedLocationTypeId: 'cold',
        venCategory: 'E',
      })
    ).toEqual({
      id: 'item-1',
      strength: { value: null },
      universalCode: { value: 'GS1-123' },
      restrictedLocationTypeId: { value: 'cold' },
      venCategory: 'E',
    });
  });

  it('makes an item a vaccine with its doses', () => {
    expect(
      packagingInput(amoxicillin, {
        ...packagingDraft(amoxicillin),
        isVaccine: true,
        vaccineDoses: 20,
      })
    ).toEqual({ id: 'item-1', isVaccine: true, vaccineDoses: 20 });
  });

  it('clears the doses of an item that stops being a vaccine', () => {
    expect(
      packagingInput(measlesVaccine, {
        ...packagingDraft(measlesVaccine),
        isVaccine: false,
      })
    ).toEqual({ id: 'item-2', isVaccine: false, vaccineDoses: 0 });
  });

  it('sends a new pack size and volume', () => {
    expect(
      packagingInput(amoxicillin, {
        ...packagingDraft(amoxicillin),
        defaultPackSize: 50,
        volumePerPack: undefined,
      })
    ).toEqual({ id: 'item-1', defaultPackSize: 50, volumePerPack: 0 });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the item comes back', () => {
    expect(
      insertItemOutcome(
        insertResult({ __typename: 'CentralItemNode', id: 'new' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateItemOutcome(
        updateResult({ __typename: 'CentralItemNode', id: 'item-1' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it.each([
    ['CentralItemCodeRequired', 'code'],
    ['UniqueValueViolation', 'code'],
    ['CentralItemNameRequired', 'name'],
    ['CentralUnitDoesNotExist', 'unitId'],
    ['CentralItemDefaultPackSizeBelowOne', 'defaultPackSize'],
    ['CentralItemNegativeVaccineDoses', 'vaccineDoses'],
    ['CentralItemDosesOnNonVaccine', 'isVaccine'],
    ['CentralItemNegativeVolumePerPack', 'volumePerPack'],
    ['CentralLocationTypeDoesNotExist', 'restrictedLocationTypeId'],
    ['CentralItemHasOpenStockIn', 'isActive'],
    ['RecordAlreadyExist', 'form'],
    ['RecordNotFound', 'form'],
  ])('puts %s beside %s', (typename, field) => {
    expect(rejectedUpdate(typename)).toMatchObject({
      kind: 'rejected',
      field,
    });
  });

  it('shows an unknown rule with the server’s own words', () => {
    expect(rejectedUpdate('SomethingNew')).toEqual({
      kind: 'rejected-unknown',
      description: 'server says no',
    });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(updateItemOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});

describe('where a card shows a rule', () => {
  it('beside its own field, else in its banner', () => {
    expect(placeInCard('code', DETAILS_FIELDS)).toBe('code');
    expect(placeInCard('isActive', DETAILS_FIELDS)).toBe('isActive');
    // A pack-size rule answering the Details card's save: the banner.
    expect(placeInCard('defaultPackSize', DETAILS_FIELDS)).toBe('form');
    expect(placeInCard('defaultPackSize', PACKAGING_FIELDS)).toBe(
      'defaultPackSize'
    );
    expect(placeInCard('form', PACKAGING_FIELDS)).toBe('form');
  });
});
