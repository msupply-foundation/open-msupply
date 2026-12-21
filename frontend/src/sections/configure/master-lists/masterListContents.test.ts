import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  DeleteCentralMasterListLineResult,
  DeleteCentralMasterListNameJoinResult,
  InsertCentralMasterListLineResult,
  InsertCentralMasterListNameJoinResult,
  UpdateCentralMasterListLineResult,
} from './masterLists.generated';
import {
  deleteJoinOutcome,
  deleteLineOutcome,
  initialLinesView,
  insertJoinInput,
  insertJoinOutcome,
  insertLineInput,
  insertLineOutcome,
  linesVariables,
  offsetAfterRemoval,
  storesToOffer,
  updateLineOutcome,
  updateLinePriceInput,
  type MasterListLine,
  type MasterListNameJoin,
  type StoreOption,
} from './masterListContents';

const amoxicillin: MasterListLine = {
  id: 'line-1',
  masterListId: 'list-1',
  itemId: 'item-1',
  itemCode: 'AMX250',
  itemName: 'Amoxicillin 250mg',
  unit: 'Capsule',
  pricePerUnit: 0.5,
};
const unpriced: MasterListLine = {
  ...amoxicillin,
  id: 'line-2',
  pricePerUnit: null,
};

const store = (id: string, code: string, nameId: string): StoreOption => ({
  id,
  code,
  name: `Store ${code}`,
  nameId,
  isDisabled: false,
});
const join = (
  id: string,
  nameId: string,
  isStore = true
): MasterListNameJoin => ({
  id,
  masterListId: 'list-1',
  nameId,
  nameCode: nameId.toUpperCase(),
  nameName: `Name ${nameId}`,
  isStore,
  storeId: isStore ? `store-${nameId}` : null,
  storeCode: isStore ? nameId.toUpperCase() : null,
});

const answer = <D>(data: D): GraphqlResult<D> => ({ kind: 'success', data });

describe('the items on a list', () => {
  it('asks the server for one page, searched and sorted', () => {
    expect(linesVariables('store', 'list-1', initialLinesView())).toEqual({
      storeId: 'store',
      masterListId: 'list-1',
      page: { first: 20, offset: 0 },
      filter: null,
      sort: { key: 'name', desc: false },
    });
    expect(
      linesVariables('store', 'list-1', {
        search: ' amox ',
        sort: { key: 'code', desc: true },
        offset: 40,
        pageSize: 20,
      })
    ).toEqual({
      storeId: 'store',
      masterListId: 'list-1',
      page: { first: 20, offset: 40 },
      filter: { itemCodeOrName: 'amox' },
      sort: { key: 'code', desc: true },
    });
  });

  it('steps back a page when the last line on it is removed', () => {
    const view = { ...initialLinesView(), offset: 20 };
    // 21 lines: page 2 holds one; removing it leaves 20, all on page 1.
    expect(offsetAfterRemoval(view, 21)).toBe(0);
    // 25 lines: page 2 still has four after one goes.
    expect(offsetAfterRemoval(view, 25)).toBe(20);
    expect(offsetAfterRemoval(initialLinesView(), 1)).toBe(0);
  });

  it('adds an item with no price', () => {
    expect(insertLineInput('new', 'list-1', 'item-9')).toEqual({
      id: 'new',
      masterListId: 'list-1',
      itemId: 'item-9',
    });
  });

  it('sends a changed price, a cleared one as null, and nothing unchanged', () => {
    expect(updateLinePriceInput(amoxicillin, 0.75)).toEqual({
      id: 'line-1',
      pricePerUnit: { value: 0.75 },
    });
    expect(updateLinePriceInput(amoxicillin, undefined)).toEqual({
      id: 'line-1',
      pricePerUnit: { value: null },
    });
    expect(updateLinePriceInput(amoxicillin, 0.5)).toBeUndefined();
    expect(updateLinePriceInput(unpriced, undefined)).toBeUndefined();
  });

  it('puts a line already on the list beside the item picker', () => {
    expect(
      insertLineOutcome(
        answer<InsertCentralMasterListLineResult>({
          centralServer: {
            masterList: {
              insertMasterListLine: {
                __typename: 'InsertCentralMasterListLineError',
                error: {
                  __typename: 'CentralMasterListLineDuplicate',
                  description: '',
                },
              },
            },
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'item',
      messageKey: 'configure.master-lists.error.item-already-on-list',
    });
  });

  it('puts a negative price beside the price', () => {
    expect(
      updateLineOutcome(
        answer<UpdateCentralMasterListLineResult>({
          centralServer: {
            masterList: {
              updateMasterListLine: {
                __typename: 'UpdateCentralMasterListLineError',
                error: {
                  __typename: 'CentralMasterListLineNegativePrice',
                  description: '',
                },
              },
            },
          },
        })
      )
    ).toMatchObject({ field: 'price' });
  });

  it('puts a protected list in the banner when a line is removed', () => {
    expect(
      deleteLineOutcome(
        answer<DeleteCentralMasterListLineResult>({
          centralServer: {
            masterList: {
              deleteMasterListLine: {
                __typename: 'DeleteCentralMasterListLineError',
                error: {
                  __typename: 'CentralMasterListProtected',
                  description: '',
                },
              },
            },
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.master-lists.error.protected',
    });
    expect(
      deleteLineOutcome(
        answer<DeleteCentralMasterListLineResult>({
          centralServer: {
            masterList: {
              deleteMasterListLine: { __typename: 'DeleteResponse', id: 'x' },
            },
          },
        })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('shows the server description for a rule it has no message for', () => {
    expect(
      deleteLineOutcome(
        answer({
          centralServer: {
            masterList: {
              deleteMasterListLine: {
                __typename: 'DeleteCentralMasterListLineError',
                // A rule a newer server might add.
                error: { __typename: 'SomethingNew', description: 'Nope' },
              },
            },
          },
        } as unknown as DeleteCentralMasterListLineResult)
      )
    ).toEqual({ kind: 'rejected-unknown', description: 'Nope' });
  });
});

describe('the stores a list is joined to', () => {
  it('offers only the stores not joined yet, by code', () => {
    const stores = [
      store('s3', 'C', 'n3'),
      store('s1', 'A', 'n1'),
      store('s2', 'B', 'n2'),
    ];
    expect(
      storesToOffer(stores, [join('j1', 'n2')]).map(option => option.id)
    ).toEqual(['s1', 's3']);
  });

  it('never offers a name that is not a store, joined or not', () => {
    // A join to a non-store name hides no store from the picker.
    expect(
      storesToOffer([store('s1', 'A', 'n1')], [join('j9', 'n9', false)]).map(
        option => option.id
      )
    ).toEqual(['s1']);
  });

  it('joins the store by its name', () => {
    expect(insertJoinInput('new', 'list-1', 'n1')).toEqual({
      id: 'new',
      masterListId: 'list-1',
      nameId: 'n1',
    });
  });

  it('puts a store already joined beside the store picker', () => {
    expect(
      insertJoinOutcome(
        answer<InsertCentralMasterListNameJoinResult>({
          centralServer: {
            masterList: {
              insertMasterListNameJoin: {
                __typename: 'InsertCentralMasterListNameJoinError',
                error: {
                  __typename: 'CentralMasterListNameJoinDuplicate',
                  description: '',
                },
              },
            },
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'store',
      messageKey: 'configure.master-lists.error.store-already-joined',
    });
  });

  it('puts a rule about removing a join in the banner', () => {
    expect(
      deleteJoinOutcome(
        answer<DeleteCentralMasterListNameJoinResult>({
          centralServer: {
            masterList: {
              deleteMasterListNameJoin: {
                __typename: 'DeleteCentralMasterListNameJoinError',
                error: { __typename: 'RecordNotFound', description: '' },
              },
            },
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.master-lists.error.join-not-found',
    });
  });
});
