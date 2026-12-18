import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  InsertCentralStoreResult,
  UpdateCentralStoreResult,
} from './storeRecords.generated';
import {
  canSaveStore,
  draftFromStore,
  filterStores,
  insertInput,
  insertStoreOutcome,
  newStoreDraft,
  savedStore,
  storeChanged,
  storePropertiesPath,
  supplyingStoreChoices,
  updateInput,
  updateStoreOutcome,
  type CentralStore,
} from './storeEditor';

const warehouse: CentralStore = {
  id: 'store-warehouse',
  code: 'WH',
  name: 'Central Warehouse',
  nameId: 'name-warehouse',
  siteId: 1,
  siteName: 'Capital site',
  storeMode: 'STORE',
  isDisabled: false,
  createdDate: '2026-01-01',
  supplyingStoreId: null,
  supplyingStoreCode: null,
  supplyingStoreName: null,
};
const clinic: CentralStore = {
  id: 'store-clinic',
  code: 'BHC',
  name: 'Buka Health Centre',
  nameId: 'name-clinic',
  siteId: 2,
  siteName: 'Buka site',
  storeMode: 'DISPENSARY',
  isDisabled: false,
  createdDate: null,
  supplyingStoreId: 'store-warehouse',
  supplyingStoreCode: 'WH',
  supplyingStoreName: 'Central Warehouse',
};
const closedPost: CentralStore = {
  ...clinic,
  id: 'store-closed',
  code: 'OLD',
  name: 'Old Health Post',
  isDisabled: true,
  supplyingStoreId: null,
  supplyingStoreCode: null,
  supplyingStoreName: null,
};

const insertResult = (
  insertStore: InsertCentralStoreResult['centralServer']['store']['insertStore']
): GraphqlResult<InsertCentralStoreResult> => ({
  kind: 'success',
  data: { centralServer: { store: { insertStore } } },
});
const updateResult = (
  updateStore: UpdateCentralStoreResult['centralServer']['store']['updateStore']
): GraphqlResult<UpdateCentralStoreResult> => ({
  kind: 'success',
  data: { centralServer: { store: { updateStore } } },
});
const updateError = (
  typename: Extract<
    UpdateCentralStoreResult['centralServer']['store']['updateStore'],
    { error: unknown }
  >['error']['__typename']
) =>
  updateResult({
    __typename: 'UpdateCentralStoreError',
    error: { __typename: typename, description: 'from the server' },
  });

describe('the list', () => {
  const all = [warehouse, clinic, closedPost];

  it('shows every store, disabled ones too, for a blank search', () => {
    expect(filterStores(all, '  ').map(store => store.id)).toEqual([
      'store-warehouse',
      'store-clinic',
      'store-closed',
    ]);
  });

  it('matches code, name, site and supplying store, case ignored', () => {
    expect(filterStores(all, 'bhc').map(store => store.id)).toEqual([
      'store-clinic',
    ]);
    expect(filterStores(all, 'old health').map(store => store.id)).toEqual([
      'store-closed',
    ]);
    expect(filterStores(all, 'capital').map(store => store.id)).toEqual([
      'store-warehouse',
    ]);
    // The warehouse supplies the clinic, so searching for it finds both.
    expect(filterStores(all, 'Warehouse').map(store => store.id)).toEqual([
      'store-warehouse',
      'store-clinic',
    ]);
    expect(filterStores(all, 'nowhere')).toEqual([]);
  });
});

describe('choosing a supplying store', () => {
  const all = [warehouse, clinic, closedPost];

  it('offers every other store that is not disabled', () => {
    expect(
      supplyingStoreChoices(all, 'store-clinic', null).map(store => store.id)
    ).toEqual(['store-warehouse']);
    // A new store has no id yet: every enabled store can supply it.
    expect(
      supplyingStoreChoices(all, undefined, null).map(store => store.id)
    ).toEqual(['store-warehouse', 'store-clinic']);
  });

  it('keeps a disabled store that is already chosen, so it can be shown', () => {
    expect(
      supplyingStoreChoices(all, 'store-warehouse', 'store-closed').map(
        store => store.id
      )
    ).toEqual(['store-clinic', 'store-closed']);
  });
});

describe('adding a store', () => {
  it('starts empty: nothing comes from the store the admin is in', () => {
    expect(newStoreDraft()).toEqual({
      name: '',
      code: '',
      siteId: undefined,
      storeMode: 'STORE',
      supplyingStoreId: null,
      isDisabled: false,
    });
  });

  it('needs a name, a code and a site', () => {
    const ready = {
      ...newStoreDraft(),
      name: 'Ward 3',
      code: 'W3',
      siteId: 2,
    };
    expect(canSaveStore(ready)).toBe(true);
    expect(canSaveStore({ ...ready, name: '  ' })).toBe(false);
    expect(canSaveStore({ ...ready, code: '' })).toBe(false);
    expect(canSaveStore({ ...ready, siteId: undefined })).toBe(false);
  });

  it('sends the trimmed name and code, the site, mode and supplier', () => {
    expect(
      insertInput('new-id', {
        ...newStoreDraft(),
        name: ' Ward 3 ',
        code: ' W3 ',
        siteId: 2,
        storeMode: 'DISPENSARY',
        supplyingStoreId: 'store-warehouse',
      })
    ).toEqual({
      id: 'new-id',
      name: 'Ward 3',
      code: 'W3',
      siteId: 2,
      storeMode: 'DISPENSARY',
      supplyingStoreId: 'store-warehouse',
    });
  });
});

describe('changing a store', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(clinic, draftFromStore(clinic))).toEqual({
      id: 'store-clinic',
    });
    expect(storeChanged(clinic, draftFromStore(clinic))).toBe(false);
    expect(
      updateInput(clinic, {
        ...draftFromStore(clinic),
        name: 'Buka Clinic',
        siteId: 1,
        storeMode: 'STORE',
      })
    ).toEqual({
      id: 'store-clinic',
      name: 'Buka Clinic',
      siteId: 1,
      storeMode: 'STORE',
    });
  });

  it('changes the code', () => {
    expect(
      updateInput(clinic, { ...draftFromStore(clinic), code: 'BHC2 ' })
    ).toEqual({ id: 'store-clinic', code: 'BHC2' });
  });

  it('sets, changes or clears the supplying store', () => {
    expect(
      updateInput(warehouse, {
        ...draftFromStore(warehouse),
        supplyingStoreId: 'store-clinic',
      })
    ).toEqual({
      id: 'store-warehouse',
      supplyingStoreId: { value: 'store-clinic' },
    });
    expect(
      updateInput(clinic, { ...draftFromStore(clinic), supplyingStoreId: null })
    ).toEqual({ id: 'store-clinic', supplyingStoreId: { value: null } });
  });

  it('disables a store, or enables it again', () => {
    expect(
      updateInput(clinic, { ...draftFromStore(clinic), isDisabled: true })
    ).toEqual({ id: 'store-clinic', isDisabled: true });
    expect(
      updateInput(closedPost, {
        ...draftFromStore(closedPost),
        isDisabled: false,
      })
    ).toEqual({ id: 'store-closed', isDisabled: false });
    expect(
      storeChanged(clinic, { ...draftFromStore(clinic), isDisabled: true })
    ).toBe(true);
  });

  it('shows the store as the save returned it', () => {
    expect(
      savedStore(
        updateResult({
          __typename: 'CentralStoreNode',
          ...clinic,
          name: 'Buka Clinic',
        })
      )
    ).toEqual({ ...clinic, name: 'Buka Clinic' });
    expect(savedStore(updateError('RecordNotFound'))).toBeUndefined();
    expect(savedStore({ kind: 'unexpectedError' })).toBeUndefined();
  });
});

describe('what a save comes back as', () => {
  it('is saved when the store comes back', () => {
    expect(
      insertStoreOutcome(
        insertResult({ __typename: 'CentralStoreNode', id: 'new-id' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateStoreOutcome(
        updateResult({ __typename: 'CentralStoreNode', ...clinic })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts each rule about one field beside that field', () => {
    const fieldOf = (
      typename: Parameters<typeof updateError>[0]
    ): string | undefined => {
      const outcome = updateStoreOutcome(updateError(typename));
      return outcome.kind === 'rejected' ? outcome.field : undefined;
    };
    expect(fieldOf('CentralStoreNameRequired')).toBe('name');
    expect(fieldOf('CentralStoreCodeRequired')).toBe('code');
    expect(fieldOf('UniqueValueViolation')).toBe('code');
    expect(fieldOf('CentralStoreCodeReserved')).toBe('code');
    expect(fieldOf('CentralStoreSiteNotFound')).toBe('siteId');
    expect(fieldOf('CentralStoreSupplyingStoreNotFound')).toBe(
      'supplyingStoreId'
    );
    expect(fieldOf('CentralStoreSuppliesItself')).toBe('supplyingStoreId');
  });

  it('puts locking the admin out, or a vanished store, in the banner', () => {
    expect(updateStoreOutcome(updateError('CentralStoreLocksOutSelf'))).toEqual(
      {
        kind: 'rejected',
        field: 'form',
        messageKey: 'configure.store-records.error.locks-out-self',
      }
    );
    expect(updateStoreOutcome(updateError('RecordNotFound'))).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.store-records.error.not-found',
    });
  });

  it('puts a clash of new ids in the banner when adding', () => {
    for (const typename of [
      'RecordAlreadyExist',
      'CentralStoreNameAlreadyExists',
    ] as const)
      expect(
        insertStoreOutcome(
          insertResult({
            __typename: 'InsertCentralStoreError',
            error: { __typename: typename, description: '' },
          })
        )
      ).toEqual({
        kind: 'rejected',
        field: 'form',
        messageKey: 'configure.store-records.error.already-exists',
      });
  });

  it('shows the server’s own words for a rule it has no message for', () => {
    expect(
      insertStoreOutcome({
        kind: 'success',
        data: {
          centralServer: {
            store: {
              insertStore: {
                __typename: 'InsertCentralStoreError',
                error: {
                  // A rule a newer server adds.
                  __typename: 'SomethingNew' as 'RecordAlreadyExist',
                  description: 'Something new',
                },
              },
            },
          },
        },
      })
    ).toEqual({ kind: 'rejected-unknown', description: 'Something new' });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(insertStoreOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});

describe('the link to Store properties', () => {
  it('opens the register searched for this store’s code', () => {
    const path = storePropertiesPath('BHC');
    expect(path.startsWith('configure/stores?query=')).toBe(true);
    const query = decodeURIComponent(path.split('?query=')[1] ?? '');
    expect(JSON.parse(query)).toEqual({
      filter: { codeOrName: { like: 'BHC' } },
    });
  });
});
