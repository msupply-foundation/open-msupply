import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  InsertCentralMasterListResult,
  UpdateCentralMasterListResult,
} from './masterLists.generated';
import {
  canSaveMasterList,
  draftFromMasterList,
  hasChanges,
  insertInput,
  insertMasterListOutcome,
  listFilter,
  newMasterListDraft,
  placeOn,
  updateInput,
  updateMasterListOutcome,
  type MasterList,
} from './masterListEditor';

const essentials: MasterList = {
  id: 'list-1',
  name: 'Essential medicines',
  code: 'EML',
  description: 'The national list',
  isActive: true,
  isDefaultPriceList: false,
  discountPercentage: null,
  isProgram: false,
  lineCount: 120,
  nameCount: 4,
};

const insertResult = (
  insertMasterList: InsertCentralMasterListResult['centralServer']['masterList']['insertMasterList']
): GraphqlResult<InsertCentralMasterListResult> => ({
  kind: 'success',
  data: { centralServer: { masterList: { insertMasterList } } },
});
const updateResult = (
  updateMasterList: UpdateCentralMasterListResult['centralServer']['masterList']['updateMasterList']
): GraphqlResult<UpdateCentralMasterListResult> => ({
  kind: 'success',
  data: { centralServer: { masterList: { updateMasterList } } },
});

describe('the list', () => {
  it('sends the search text and the status as the filter', () => {
    expect(listFilter('', 'all')).toEqual({ text: null, isActive: null });
    expect(listFilter('  EML ', 'active')).toEqual({
      text: 'EML',
      isActive: true,
    });
    expect(listFilter('x', 'inactive')).toEqual({
      text: 'x',
      isActive: false,
    });
  });
});

describe('adding a list', () => {
  it('needs a name that is not blank', () => {
    expect(canSaveMasterList(newMasterListDraft('new'))).toBe(false);
    expect(
      canSaveMasterList({ ...newMasterListDraft('new'), name: '  ' })
    ).toBe(false);
    expect(
      canSaveMasterList({ ...newMasterListDraft('new'), name: 'Vaccines' })
    ).toBe(true);
  });

  it('sends the trimmed name, code and description', () => {
    expect(
      insertInput({
        ...newMasterListDraft('new'),
        name: ' Vaccines ',
        code: ' VAC ',
        description: '',
      })
    ).toEqual({ id: 'new', name: 'Vaccines', code: 'VAC', description: '' });
  });

  it('puts a message for a field the dialog lacks in the banner', () => {
    const shown = ['name', 'code', 'description'] as const;
    expect(placeOn('code', shown)).toBe('code');
    expect(placeOn('discountPercentage', shown)).toBe('form');
    expect(placeOn('form', shown)).toBe('form');
  });
});

describe('changing a list', () => {
  it('sends only the fields that changed', () => {
    const unchanged = updateInput(essentials, draftFromMasterList(essentials));
    expect(unchanged).toEqual({ id: 'list-1' });
    expect(hasChanges(unchanged)).toBe(false);
    const renamed = updateInput(essentials, {
      ...draftFromMasterList(essentials),
      name: 'EML 2026',
      code: '',
    });
    expect(renamed).toEqual({ id: 'list-1', name: 'EML 2026', code: '' });
    expect(hasChanges(renamed)).toBe(true);
  });

  it('makes a list inactive, or the default price list', () => {
    expect(
      updateInput(essentials, {
        ...draftFromMasterList(essentials),
        isActive: false,
        isDefaultPriceList: true,
      })
    ).toEqual({ id: 'list-1', isActive: false, isDefaultPriceList: true });
  });

  it('sets a discount, and clears one by sending null', () => {
    expect(
      updateInput(essentials, {
        ...draftFromMasterList(essentials),
        discountPercentage: 12.5,
      })
    ).toEqual({ id: 'list-1', discountPercentage: { value: 12.5 } });
    const discounted = { ...essentials, discountPercentage: 10 };
    expect(
      updateInput(discounted, {
        ...draftFromMasterList(discounted),
        discountPercentage: undefined,
      })
    ).toEqual({ id: 'list-1', discountPercentage: { value: null } });
  });

  it('refuses a discount outside 0–100', () => {
    const draft = { ...draftFromMasterList(essentials) };
    expect(canSaveMasterList({ ...draft, discountPercentage: 100 })).toBe(true);
    expect(canSaveMasterList({ ...draft, discountPercentage: 101 })).toBe(
      false
    );
    expect(canSaveMasterList({ ...draft, discountPercentage: -1 })).toBe(false);
  });
});

describe('what a save comes back as', () => {
  it('is saved when the list comes back', () => {
    expect(
      insertMasterListOutcome(
        insertResult({ __typename: 'CentralMasterListNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateMasterListOutcome(
        updateResult({ __typename: 'CentralMasterListNode', ...essentials })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts a taken name beside Name and a taken code beside Code', () => {
    expect(
      insertMasterListOutcome(
        insertResult({
          __typename: 'InsertCentralMasterListError',
          error: {
            __typename: 'UniqueValueViolation',
            field: 'name',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'name',
      messageKey: 'configure.master-lists.error.name-taken',
    });
    expect(
      updateMasterListOutcome(
        updateResult({
          __typename: 'UpdateCentralMasterListError',
          error: {
            __typename: 'UniqueValueViolation',
            field: 'code',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'code',
      messageKey: 'configure.master-lists.error.code-taken',
    });
  });

  it('puts each field rule beside its field', () => {
    expect(
      insertMasterListOutcome(
        insertResult({
          __typename: 'InsertCentralMasterListError',
          error: {
            __typename: 'CentralMasterListNameRequired',
            description: '',
          },
        })
      )
    ).toMatchObject({ field: 'name' });
    expect(
      updateMasterListOutcome(
        updateResult({
          __typename: 'UpdateCentralMasterListError',
          error: {
            __typename: 'CentralMasterListDiscountOutOfRange',
            description: '',
          },
        })
      )
    ).toMatchObject({ field: 'discountPercentage' });
    expect(
      updateMasterListOutcome(
        updateResult({
          __typename: 'UpdateCentralMasterListError',
          error: {
            __typename: 'CentralMasterListDefaultPriceListTaken',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'isDefaultPriceList',
      messageKey: 'configure.master-lists.error.default-price-list-taken',
    });
  });

  it('puts a rule about the whole list in the banner', () => {
    expect(
      insertMasterListOutcome(
        insertResult({
          __typename: 'InsertCentralMasterListError',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        })
      )
    ).toMatchObject({ field: 'form' });
    expect(
      updateMasterListOutcome(
        updateResult({
          __typename: 'UpdateCentralMasterListError',
          error: { __typename: 'CentralMasterListProtected', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.master-lists.error.protected',
    });
    expect(
      updateMasterListOutcome(
        updateResult({
          __typename: 'UpdateCentralMasterListError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toMatchObject({ field: 'form' });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(insertMasterListOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
    expect(updateMasterListOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});
