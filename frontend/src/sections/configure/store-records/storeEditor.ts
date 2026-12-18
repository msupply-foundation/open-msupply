import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralStoreRowFragment,
  InsertCentralStoreResult,
  InsertCentralStoreVariables,
  UpdateCentralStoreResult,
  UpdateCentralStoreVariables,
} from './storeRecords.generated';

/*
 * Configure › Store › Stores — the store editor's logic, pure so it is pinned
 * by tests (storeEditor.test.ts): the list's search, the draft the Add store
 * dialog and the General card edit, what each save sends, and where each rule
 * the server can name shows its message.
 */

export type CentralStore = CentralStoreRowFragment;
export type StoreMode = CentralStore['storeMode'];

/** What the dialog and the General card edit. `siteId` is undefined until a
 *  site is picked; `isDisabled` only applies to an edit (a new store is
 *  enabled). */
export interface StoreDraft {
  name: string;
  code: string;
  siteId: number | undefined;
  storeMode: StoreMode;
  supplyingStoreId: string | null;
  isDisabled: boolean;
}

/** The fields a rule's message can go beside. */
export type StoreField = 'name' | 'code' | 'siteId' | 'supplyingStoreId';

/** The stores whose code, name, site or supplying store holds the search
 *  term, case ignored; every store for a blank search. The server's order
 *  (by code) is kept. */
export const filterStores = (
  stores: readonly CentralStore[],
  search: string
): CentralStore[] => {
  const term = search.trim().toLocaleLowerCase();
  if (!term) return [...stores];
  return stores.filter(store =>
    [
      store.code,
      store.name,
      store.siteName ?? '',
      store.supplyingStoreCode ?? '',
      store.supplyingStoreName ?? '',
    ].some(value => value.toLocaleLowerCase().includes(term))
  );
};

/** The stores that can supply `storeId` (undefined for a new store): every
 *  other store that is not disabled, plus the one already chosen even if it
 *  has since been disabled, so the picker can still show it. */
export const supplyingStoreChoices = (
  stores: readonly CentralStore[],
  storeId: string | undefined,
  chosenId: string | null
): CentralStore[] =>
  stores.filter(
    store =>
      store.id !== storeId && (!store.isDisabled || store.id === chosenId)
  );

/** A new store holds nothing of the store the admin is logged in to. */
export const newStoreDraft = (): StoreDraft => ({
  name: '',
  code: '',
  siteId: undefined,
  storeMode: 'STORE',
  supplyingStoreId: null,
  isDisabled: false,
});

export const draftFromStore = (store: CentralStore): StoreDraft => ({
  name: store.name,
  code: store.code,
  siteId: store.siteId,
  storeMode: store.storeMode,
  supplyingStoreId: store.supplyingStoreId,
  isDisabled: store.isDisabled,
});

/** Save is offered once there is a name, a code and a site. The server checks
 *  the first two too, and its answer shows beside the field. */
export const canSaveStore = (draft: StoreDraft): boolean =>
  draft.name.trim().length > 0 &&
  draft.code.trim().length > 0 &&
  draft.siteId !== undefined;

export const insertInput = (
  id: string,
  draft: StoreDraft
): InsertCentralStoreVariables['input'] => ({
  id,
  name: draft.name.trim(),
  code: draft.code.trim(),
  // canSaveStore holds Save back until a site is picked.
  siteId: draft.siteId ?? 0,
  storeMode: draft.storeMode,
  supplyingStoreId: draft.supplyingStoreId,
});

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value, so a save never overwrites what it did not touch. */
export const updateInput = (
  store: CentralStore,
  draft: StoreDraft
): UpdateCentralStoreVariables['input'] => {
  const input: UpdateCentralStoreVariables['input'] = { id: store.id };
  const name = draft.name.trim();
  if (name !== store.name) input.name = name;
  const code = draft.code.trim();
  if (code !== store.code) input.code = code;
  if (draft.siteId !== undefined && draft.siteId !== store.siteId)
    input.siteId = draft.siteId;
  if (draft.storeMode !== store.storeMode) input.storeMode = draft.storeMode;
  if (draft.supplyingStoreId !== store.supplyingStoreId)
    input.supplyingStoreId = { value: draft.supplyingStoreId };
  if (draft.isDisabled !== store.isDisabled)
    input.isDisabled = draft.isDisabled;
  return input;
};

/** Whether an edit changes anything (Save is held back until it does). */
export const storeChanged = (store: CentralStore, draft: StoreDraft) =>
  Object.keys(updateInput(store, draft)).length > 1;

/** Where each rule the server can name shows its message. */
export const INSERT_STORE_RULES: Record<
  ErrorTypename<
    InsertCentralStoreResult['centralServer']['store']['insertStore']
  >,
  ErrorRule<StoreField>
> = {
  CentralStoreNameRequired: {
    field: 'name',
    messageKey: 'configure.store-records.error.name-required',
  },
  CentralStoreCodeRequired: {
    field: 'code',
    messageKey: 'configure.store-records.error.code-required',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.store-records.error.code-taken',
  },
  CentralStoreCodeReserved: {
    field: 'code',
    messageKey: 'configure.store-records.error.code-reserved',
  },
  CentralStoreSiteNotFound: {
    field: 'siteId',
    messageKey: 'configure.store-records.error.site-not-found',
  },
  CentralStoreSupplyingStoreNotFound: {
    field: 'supplyingStoreId',
    messageKey: 'configure.store-records.error.supplying-store-not-found',
  },
  CentralStoreSuppliesItself: {
    field: 'supplyingStoreId',
    messageKey: 'configure.store-records.error.supplies-itself',
  },
  // The store's id, or its name's, is already taken: a clash of fresh ids,
  // nothing the user typed.
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.store-records.error.already-exists',
  },
  CentralStoreNameAlreadyExists: {
    field: 'form',
    messageKey: 'configure.store-records.error.already-exists',
  },
};

export const UPDATE_STORE_RULES: Record<
  ErrorTypename<
    UpdateCentralStoreResult['centralServer']['store']['updateStore']
  >,
  ErrorRule<StoreField>
> = {
  CentralStoreNameRequired: INSERT_STORE_RULES.CentralStoreNameRequired,
  CentralStoreCodeRequired: INSERT_STORE_RULES.CentralStoreCodeRequired,
  UniqueValueViolation: INSERT_STORE_RULES.UniqueValueViolation,
  CentralStoreCodeReserved: INSERT_STORE_RULES.CentralStoreCodeReserved,
  CentralStoreSiteNotFound: INSERT_STORE_RULES.CentralStoreSiteNotFound,
  CentralStoreSupplyingStoreNotFound:
    INSERT_STORE_RULES.CentralStoreSupplyingStoreNotFound,
  CentralStoreSuppliesItself: INSERT_STORE_RULES.CentralStoreSuppliesItself,
  // Disabling or moving the store the admin is signed in to: it is about the
  // change as a whole (the site or the switch), so it goes in the banner.
  CentralStoreLocksOutSelf: {
    field: 'form',
    messageKey: 'configure.store-records.error.locks-out-self',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.store-records.error.not-found',
  },
};

export const insertStoreOutcome = (
  result: GraphqlResult<InsertCentralStoreResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.store.insertStore,
    INSERT_STORE_RULES
  );

export const updateStoreOutcome = (
  result: GraphqlResult<UpdateCentralStoreResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.store.updateStore,
    UPDATE_STORE_RULES
  );

/** The Store properties page (the facility register) narrowed to this
 *  store's code, as a store-relative path: its row opens the store's facility
 *  properties. The register keeps its search in one `?query=` JSON param. */
export const storePropertiesPath = (code: string): string =>
  `configure/stores?query=${encodeURIComponent(
    JSON.stringify({ filter: { codeOrName: { like: code } } })
  )}`;

/** The store as an update saved it, to show without reading it again; undefined
 *  when the save did not go through. */
export const savedStore = (
  result: GraphqlResult<UpdateCentralStoreResult>
): CentralStore | undefined => {
  if (result.kind !== 'success') return undefined;
  const answer = result.data.centralServer.store.updateStore;
  if (answer.__typename !== 'CentralStoreNode') return undefined;
  const { __typename: _typename, ...store } = answer;
  return store;
};
