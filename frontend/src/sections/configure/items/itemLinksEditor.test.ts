import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  AssignCentralItemCategoryResult,
  DeleteCentralItemDirectionResult,
  DeleteCentralItemStoreJoinResult,
  InsertCentralItemStoreJoinResult,
  InsertCentralItemWarningJoinResult,
  UpdateCentralItemDirectionResult,
} from './itemLinks.generated';
import {
  assignCategoryOutcome,
  attachableWarnings,
  canSaveDirection,
  canSaveStoreJoin,
  categoryChanges,
  categoryOptions,
  deleteDirectionOutcome,
  deleteStoreJoinOutcome,
  directionInsertInput,
  directionUpdateInput,
  insertStoreJoinOutcome,
  insertWarningOutcome,
  newStoreJoinDraft,
  nextDirectionPriority,
  storeJoinDraft,
  storeJoinInsertInput,
  storeJoinUpdateInput,
  storesWithoutSettings,
  updateDirectionOutcome,
  warningChanges,
  warningRows,
  type ItemDirection,
  type ItemStoreJoin,
  type ItemWarning,
} from './itemLinksEditor';

const success = <D>(data: D): GraphqlResult<D> => ({ kind: 'success', data });

describe('categories', () => {
  it('offers categories not deleted, and deleted ones the item is in', () => {
    const categories = [
      { id: 'antibiotics', name: 'Antibiotics', isDeleted: false },
      { id: 'old', name: 'Old', isDeleted: true },
      { id: 'retired', name: 'Retired', isDeleted: true },
    ];
    expect(
      categoryOptions(categories, ['retired']).map(category => category.id)
    ).toEqual(['antibiotics', 'retired']);
  });

  it('assigns the new ones and unassigns the ones taken out', () => {
    expect(categoryChanges(['a', 'b'], ['b', 'c'])).toEqual({
      assign: ['c'],
      unassign: ['a'],
    });
    expect(categoryChanges(['a'], ['a'])).toEqual({ assign: [], unassign: [] });
  });

  it('puts a missing category beside the picker', () => {
    expect(
      assignCategoryOutcome(
        success<AssignCentralItemCategoryResult>({
          centralServer: {
            itemCategory: {
              assignItemCategory: {
                __typename: 'CentralItemCategoryError',
                error: {
                  __typename: 'CentralCategoryDoesNotExist',
                  description: '',
                },
              },
            },
          },
        })
      )
    ).toMatchObject({ kind: 'rejected', field: 'categories' });
  });
});

describe('warnings', () => {
  const saved: ItemWarning[] = [
    {
      id: 'join-1',
      warningId: 'w-drowsy',
      priority: false,
      warning: {
        id: 'w-drowsy',
        code: 'DRW',
        warningText: 'May cause drowsiness',
      },
    },
  ];
  const warnings = [
    { id: 'w-drowsy', code: 'DRW', warningText: 'May cause drowsiness' },
    { id: 'w-food', code: 'FOOD', warningText: 'Take with food' },
  ];

  it('offers only warnings not on the item yet', () => {
    expect(
      attachableWarnings(warnings, warningRows(saved)).map(w => w.id)
    ).toEqual(['w-food']);
  });

  it('attaches new warnings and changes only the priorities that changed', () => {
    let next = 0;
    const newId = () => `new-${++next}`;
    expect(
      warningChanges(
        'item-1',
        saved,
        [
          { joinId: 'join-1', warningId: 'w-drowsy', priority: true },
          { warningId: 'w-food', priority: false },
        ],
        newId
      )
    ).toEqual({
      inserts: [
        { id: 'new-1', itemId: 'item-1', warningId: 'w-food', priority: false },
      ],
      updates: [{ id: 'join-1', priority: true }],
    });
    expect(warningChanges('item-1', saved, warningRows(saved), newId)).toEqual({
      inserts: [],
      updates: [],
    });
  });

  it('puts a warning already on the item beside the picker', () => {
    expect(
      insertWarningOutcome(
        success<InsertCentralItemWarningJoinResult>({
          centralServer: {
            itemWarning: {
              insertItemWarningJoin: {
                __typename: 'CentralItemWarningJoinError',
                error: {
                  __typename: 'CentralItemAlreadyHasWarning',
                  description: '',
                },
              },
            },
          },
        })
      )
    ).toMatchObject({ kind: 'rejected', field: 'warnings' });
  });
});

describe('directions', () => {
  const saved: ItemDirection = {
    id: 'dir-1',
    directions: 'Take one tablet twice a day',
    priority: 2,
  };

  it('puts a new direction after the last', () => {
    expect(nextDirectionPriority([saved, { ...saved, priority: 5 }])).toBe(6);
    expect(nextDirectionPriority([])).toBe(1);
  });

  it('needs some text', () => {
    expect(canSaveDirection({ directions: '  ', priority: 1 })).toBe(false);
    expect(canSaveDirection({ directions: 'Once a day', priority: 1 })).toBe(
      true
    );
  });

  it('adds the trimmed text with its order', () => {
    expect(
      directionInsertInput('new', 'item-1', {
        directions: ' Once a day ',
        priority: 3,
      })
    ).toEqual({
      id: 'new',
      itemId: 'item-1',
      directions: 'Once a day',
      priority: 3,
    });
  });

  it('sends only what changed', () => {
    expect(
      directionUpdateInput(saved, {
        directions: saved.directions,
        priority: 1,
      })
    ).toEqual({ id: 'dir-1', priority: 1 });
    expect(
      directionUpdateInput(saved, { directions: 'Twice', priority: 2 })
    ).toEqual({ id: 'dir-1', directions: 'Twice' });
  });

  it('puts missing text beside the field, and a vanished one in the banner', () => {
    const rejected = (typename: string) =>
      updateDirectionOutcome(
        success<UpdateCentralItemDirectionResult>({
          centralServer: {
            itemDirection: {
              updateItemDirection: {
                __typename: 'CentralItemDirectionError',
                error: { __typename: typename, description: '' } as never,
              },
            },
          },
        })
      );
    expect(rejected('CentralItemDirectionTextRequired')).toMatchObject({
      field: 'directions',
    });
    expect(rejected('RecordNotFound')).toMatchObject({ field: 'form' });
  });

  it('is deleted when the server answers with its id', () => {
    expect(
      deleteDirectionOutcome(
        success<DeleteCentralItemDirectionResult>({
          centralServer: {
            itemDirection: {
              deleteItemDirection: {
                __typename: 'DeleteResponse',
                id: 'dir-1',
              },
            },
          },
        })
      )
    ).toEqual({ kind: 'saved' });
  });
});

describe('store settings', () => {
  const join: ItemStoreJoin = {
    id: 'join-1',
    itemId: 'item-1',
    storeId: 'store-gry',
    storeCode: 'GRY',
    storeName: 'Gryffindor',
    defaultSellPricePerPack: 12.5,
    margin: 10,
    ignoreForOrders: false,
    defaultLocationId: null,
    defaultLocationCode: null,
  };
  const stores = [
    { id: 'store-gry', code: 'GRY', name: 'Gryffindor', isDisabled: false },
    { id: 'store-rav', code: 'RAV', name: 'Ravenclaw', isDisabled: false },
  ];

  it('offers only stores with no settings for the item yet', () => {
    expect(storesWithoutSettings(stores, [join]).map(s => s.id)).toEqual([
      'store-rav',
    ]);
  });

  it('needs a store before it can add settings', () => {
    expect(canSaveStoreJoin(newStoreJoinDraft())).toBe(false);
    expect(
      canSaveStoreJoin({ ...newStoreJoinDraft(), storeId: 'store-rav' })
    ).toBe(true);
  });

  it('names the store being set inside the input', () => {
    expect(
      storeJoinInsertInput('new', 'item-1', {
        storeId: 'store-rav',
        defaultSellPricePerPack: 3,
        margin: undefined,
        ignoreForOrders: true,
      })
    ).toEqual({
      id: 'new',
      itemId: 'item-1',
      storeId: 'store-rav',
      defaultSellPricePerPack: 3,
      margin: 0,
      ignoreForOrders: true,
    });
  });

  it('sends only what changed', () => {
    expect(storeJoinUpdateInput(join, storeJoinDraft(join))).toEqual({
      id: 'join-1',
    });
    expect(
      storeJoinUpdateInput(join, {
        ...storeJoinDraft(join),
        margin: 15,
        ignoreForOrders: true,
      })
    ).toEqual({ id: 'join-1', margin: 15, ignoreForOrders: true });
  });

  it('puts each rule beside its field or in the banner', () => {
    const rejected = (typename: string) =>
      insertStoreJoinOutcome(
        success<InsertCentralItemStoreJoinResult>({
          centralServer: {
            itemStoreJoin: {
              insertItemStoreJoin: {
                __typename: 'CentralItemStoreJoinError',
                error: { __typename: typename, description: '' } as never,
              },
            },
          },
        })
      );
    expect(rejected('CentralItemStoreJoinDuplicate')).toMatchObject({
      field: 'storeId',
    });
    expect(rejected('CentralItemStoreDoesNotExist')).toMatchObject({
      field: 'storeId',
    });
    expect(rejected('CentralItemStoreJoinNegativePrice')).toMatchObject({
      field: 'defaultSellPricePerPack',
    });
    expect(
      rejected('CentralItemStoreJoinLocationInAnotherStore')
    ).toMatchObject({ field: 'form' });
  });

  it('is removed when the server answers with its id', () => {
    expect(
      deleteStoreJoinOutcome(
        success<DeleteCentralItemStoreJoinResult>({
          centralServer: {
            itemStoreJoin: {
              deleteItemStoreJoin: {
                __typename: 'DeleteResponse',
                id: 'join-1',
              },
            },
          },
        })
      )
    ).toEqual({ kind: 'saved' });
  });
});
