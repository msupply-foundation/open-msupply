import type { GraphqlResult } from '@/api/graphql';
import type { LocaleKey } from '@/intl';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralNameResult,
  CentralNameStoreOptionsResult,
  CentralNamesResult,
  CentralNamesVariables,
  DeleteCentralNameResult,
  InsertCentralNameResult,
  InsertCentralNameVariables,
  SetCentralNameVisibilityResult,
  SetCentralNameVisibilityVariables,
  UpdateCentralNameResult,
  UpdateCentralNameVariables,
} from './customersSuppliers.generated';

/*
 * Configure › Customers & suppliers — the screens' logic, pure so it is pinned
 * by tests (nameEditor.test.ts): what the list asks the server for, the add
 * dialog's draft and insert, each record card's draft and the update it sends
 * (only what changed), which stores see the name, and where each rule the
 * server can name shows its message.
 */

export type NameRow =
  CentralNamesResult['centralServer']['name']['names']['nodes'][number];
export type NameRecord = NonNullable<
  CentralNameResult['centralServer']['name']['name']
>;
export type NameType = NameRecord['type'];
export type StoreOption =
  CentralNameStoreOptionsResult['centralServer']['store']['stores']['nodes'][number];

export type NameRole = 'customer' | 'supplier' | 'manufacturer' | 'donor';
export const NAME_ROLES: readonly NameRole[] = [
  'customer',
  'supplier',
  'manufacturer',
  'donor',
];

/** One role, as a word ("Customer"). */
export const ROLE_LABEL_KEYS: Record<NameRole, LocaleKey> = {
  customer: 'label.customer',
  supplier: 'label.supplier',
  manufacturer: 'label.manufacturer',
  donor: 'label.donor',
};

// ── The list ───────────────────────────────────────────────────────────────

/** The Show filter: every name, or those with one role. */
export type RoleFilter = 'all' | NameRole;
export type NameSortKey = 'code' | 'name';

export interface NamesListState {
  role: RoleFilter;
  search: string;
  /** Deleted names are left out unless the user asks for them. */
  showDeleted: boolean;
  sort: { key: NameSortKey; desc: boolean };
  offset: number;
  first: number;
}

export const DEFAULT_LIST_STATE: NamesListState = {
  role: 'all',
  search: '',
  showDeleted: false,
  sort: { key: 'name', desc: false },
  offset: 0,
  first: 50,
};

/** The Show filter's value from the URL: an unknown one shows every name. */
export const roleFilterOf = (value: string | undefined): RoleFilter =>
  NAME_ROLES.find(role => role === value) ?? 'all';

/** What the list asks the server for: the page, the role, the search, and
 *  live names only unless deleted ones are shown too. */
export const listVariables = (
  storeId: string,
  state: NamesListState
): CentralNamesVariables => {
  const filter: NonNullable<CentralNamesVariables['filter']> = {};
  const search = state.search.trim();
  if (search) filter.search = search;
  if (state.role === 'customer') filter.isCustomer = true;
  if (state.role === 'supplier') filter.isSupplier = true;
  if (state.role === 'manufacturer') filter.isManufacturer = true;
  if (state.role === 'donor') filter.isDonor = true;
  if (!state.showDeleted) filter.isDeleted = false;
  return {
    storeId,
    page: { first: state.first, offset: state.offset },
    filter,
    sort: { key: state.sort.key, desc: state.sort.desc },
  };
};

type HasRoles = Pick<
  NameRow,
  'isCustomer' | 'isSupplier' | 'isManufacturer' | 'isDonor'
>;

/** The name's roles, in the order they are always listed. */
export const rolesOf = (name: HasRoles): NameRole[] =>
  NAME_ROLES.filter(role => hasRole(name, role));

export const hasRole = (name: HasRoles, role: NameRole): boolean => {
  switch (role) {
    case 'customer':
      return name.isCustomer;
    case 'supplier':
      return name.isSupplier;
    case 'manufacturer':
      return name.isManufacturer;
    case 'donor':
      return name.isDonor;
  }
};

/** The marks a list row's Status shows: a store, on hold, deleted. */
export type NameMark = 'store' | 'on-hold' | 'deleted';
export const marksOf = (
  name: Pick<NameRow, 'isStore' | 'onHold' | 'deletedDatetime'>
): NameMark[] => {
  const marks: NameMark[] = [];
  if (name.isStore) marks.push('store');
  if (name.onHold) marks.push('on-hold');
  if (name.deletedDatetime) marks.push('deleted');
  return marks;
};

// ── Text fields: blank is no value ─────────────────────────────────────────

const textOf = (value: string): string | null => value.trim() || null;

/** An optional text field's part of an update: absent when unchanged, so a
 *  save never overwrites what it did not touch; `{ value: null }` clears it. */
const nullableText = (
  draft: string,
  saved: string | null
): { value: string | null } | undefined => {
  const value = textOf(draft);
  return value === (saved ?? null) ? undefined : { value };
};

const nullableNumber = (
  draft: number | undefined,
  saved: number | null
): { value: number | null } | undefined => {
  const value = draft ?? null;
  return value === saved ? undefined : { value };
};

// ── Adding a name ──────────────────────────────────────────────────────────

export interface NewNameDraft {
  id: string;
  name: string;
  code: string;
  roles: NameRole[];
}

/** A new name, with the role the list was filtered to already ticked. */
export const newNameDraft = (id: string, filter: RoleFilter): NewNameDraft => ({
  id,
  name: '',
  code: '',
  roles: filter === 'all' ? [] : [filter],
});

/** Save is offered once there is a name and a code. The server checks both
 *  too, and its answer shows beside the field. */
export const canSaveNewName = (draft: NewNameDraft): boolean =>
  draft.name.trim().length > 0 && draft.code.trim().length > 0;

/** A role ticked or unticked, keeping the roles' order. */
export const withRole = (
  roles: readonly NameRole[],
  role: NameRole,
  on: boolean
): NameRole[] => NAME_ROLES.filter(r => (r === role ? on : roles.includes(r)));

/** A name added here is a facility: a store's name is added with its store. */
export const insertInput = (
  draft: NewNameDraft
): InsertCentralNameVariables['input'] => ({
  id: draft.id,
  name: draft.name.trim(),
  code: draft.code.trim(),
  type: 'FACILITY',
  isCustomer: draft.roles.includes('customer'),
  isSupplier: draft.roles.includes('supplier'),
  isManufacturer: draft.roles.includes('manufacturer'),
  isDonor: draft.roles.includes('donor'),
  onHold: false,
});

// ── The record's cards ─────────────────────────────────────────────────────

type UpdateInput = UpdateCentralNameVariables['input'];

/** The types a name can be given here. STORE is not one: a store's name is
 *  added and changed with its store. */
export const EDITABLE_TYPES: readonly Exclude<NameType, 'STORE'>[] = [
  'FACILITY',
  'OTHERS',
  'BUILD',
  'INVAD',
  'REPACK',
];

export const TYPE_LABEL_KEYS: Record<NameType, LocaleKey> = {
  FACILITY: 'label.facility',
  OTHERS: 'configure.customers-suppliers.type.others',
  BUILD: 'configure.customers-suppliers.type.build',
  INVAD: 'configure.customers-suppliers.type.invad',
  REPACK: 'label.repack',
  STORE: 'label.store',
};

/** Details: who they are. */
export interface DetailsDraft {
  name: string;
  code: string;
  type: NameType;
  roles: NameRole[];
  onHold: boolean;
  comment: string;
}

export const detailsDraft = (name: NameRecord): DetailsDraft => ({
  name: name.name,
  code: name.code,
  type: name.type,
  roles: rolesOf(name),
  onHold: name.onHold,
  comment: name.comment ?? '',
});

/** A store's name takes its code, name and type from the store, so they are
 *  never sent for one (the server would refuse them: CentralNameIsStore). */
export const detailsUpdate = (
  name: NameRecord,
  draft: DetailsDraft
): UpdateInput => {
  const input: UpdateInput = { id: name.id };
  if (!name.isStore) {
    const newName = draft.name.trim();
    if (newName !== name.name) input.name = newName;
    const code = draft.code.trim();
    if (code !== name.code) input.code = code;
    if (draft.type !== name.type) input.type = draft.type;
  }
  const isCustomer = draft.roles.includes('customer');
  if (isCustomer !== name.isCustomer) input.isCustomer = isCustomer;
  const isSupplier = draft.roles.includes('supplier');
  if (isSupplier !== name.isSupplier) input.isSupplier = isSupplier;
  const isManufacturer = draft.roles.includes('manufacturer');
  if (isManufacturer !== name.isManufacturer)
    input.isManufacturer = isManufacturer;
  const isDonor = draft.roles.includes('donor');
  if (isDonor !== name.isDonor) input.isDonor = isDonor;
  if (draft.onHold !== name.onHold) input.onHold = draft.onHold;
  const comment = nullableText(draft.comment, name.comment);
  if (comment) input.comment = comment;
  return input;
};

/** Details can be saved once its name and code are not blank (a store's
 *  are not edited here, so they never block). */
export const canSaveDetails = (name: NameRecord, draft: DetailsDraft) =>
  name.isStore ||
  (draft.name.trim().length > 0 && draft.code.trim().length > 0);

/** Contact & location. */
export interface ContactDraft {
  address1: string;
  address2: string;
  country: string;
  phone: string;
  email: string;
  website: string;
}

export const contactDraft = (name: NameRecord): ContactDraft => ({
  address1: name.address1 ?? '',
  address2: name.address2 ?? '',
  country: name.country ?? '',
  phone: name.phone ?? '',
  email: name.email ?? '',
  website: name.website ?? '',
});

export const contactUpdate = (
  name: NameRecord,
  draft: ContactDraft
): UpdateInput => {
  const input: UpdateInput = { id: name.id };
  const address1 = nullableText(draft.address1, name.address1);
  if (address1) input.address1 = address1;
  const address2 = nullableText(draft.address2, name.address2);
  if (address2) input.address2 = address2;
  const country = nullableText(draft.country, name.country);
  if (country) input.country = country;
  const phone = nullableText(draft.phone, name.phone);
  if (phone) input.phone = phone;
  const email = nullableText(draft.email, name.email);
  if (email) input.email = email;
  const website = nullableText(draft.website, name.website);
  if (website) input.website = website;
  return input;
};

/** Identifiers & terms. */
export interface TermsDraft {
  chargeCode: string;
  /** '' for no currency. */
  currencyId: string;
  margin: number | undefined;
  freightFactor: number | undefined;
  hshCode: string;
  hshName: string;
}

export const termsDraft = (name: NameRecord): TermsDraft => ({
  chargeCode: name.chargeCode ?? '',
  currencyId: name.currencyId ?? '',
  margin: name.margin ?? undefined,
  freightFactor: name.freightFactor ?? undefined,
  hshCode: name.hshCode ?? '',
  hshName: name.hshName ?? '',
});

export const termsUpdate = (
  name: NameRecord,
  draft: TermsDraft
): UpdateInput => {
  const input: UpdateInput = { id: name.id };
  const chargeCode = nullableText(draft.chargeCode, name.chargeCode);
  if (chargeCode) input.chargeCode = chargeCode;
  const currencyId = nullableText(draft.currencyId, name.currencyId);
  if (currencyId) input.currencyId = currencyId;
  const margin = nullableNumber(draft.margin, name.margin);
  if (margin) input.margin = margin;
  const freightFactor = nullableNumber(draft.freightFactor, name.freightFactor);
  if (freightFactor) input.freightFactor = freightFactor;
  const hshCode = nullableText(draft.hshCode, name.hshCode);
  if (hshCode) input.hshCode = hshCode;
  const hshName = nullableText(draft.hshName, name.hshName);
  if (hshName) input.hshName = hshName;
  return input;
};

/** Whether an update would change anything (more than its id). */
export const changesSomething = (input: UpdateInput): boolean =>
  Object.keys(input).length > 1;

// ── Which stores see the name ──────────────────────────────────────────────

/** A store ticked or unticked. */
export const withStore = (
  storeIds: readonly string[],
  storeId: string,
  on: boolean
): string[] =>
  on
    ? storeIds.includes(storeId)
      ? [...storeIds]
      : [...storeIds, storeId]
    : storeIds.filter(id => id !== storeId);

/** The stores the picker lists: matching the search by code or name, in
 *  code order. */
export const storesMatching = (
  stores: readonly StoreOption[],
  search: string
): StoreOption[] => {
  const text = search.trim().toLowerCase();
  return stores
    .filter(
      store =>
        !text ||
        store.code.toLowerCase().includes(text) ||
        store.name.toLowerCase().includes(text)
    )
    .sort((a, b) => a.code.localeCompare(b.code));
};

export const visibilityInput = (
  nameId: string,
  storeIds: readonly string[]
): SetCentralNameVisibilityVariables['input'] => ({
  nameId,
  storeIds: [...storeIds].sort(),
});

// ── Where each rule's message goes ─────────────────────────────────────────

/** The fields a rule's message can go beside. */
export type NameField =
  'name' | 'code' | 'type' | 'currencyId' | 'freightFactor';

const NAME_REQUIRED: ErrorRule<NameField> = {
  field: 'name',
  messageKey: 'configure.customers-suppliers.error.name-required',
};
const CODE_REQUIRED: ErrorRule<NameField> = {
  field: 'code',
  messageKey: 'configure.customers-suppliers.error.code-required',
};
const CODE_TAKEN: ErrorRule<NameField> = {
  field: 'code',
  messageKey: 'configure.customers-suppliers.error.code-taken',
};
const PROTECTED: ErrorRule<NameField> = {
  field: 'form',
  messageKey: 'configure.customers-suppliers.error.protected',
};
const INVALID_CUSTOM_DATA: ErrorRule<NameField> = {
  field: 'form',
  messageKey: 'configure.customers-suppliers.error.invalid-custom-data',
};
const FREIGHT_FACTOR: ErrorRule<NameField> = {
  field: 'freightFactor',
  messageKey: 'configure.customers-suppliers.error.freight-factor-minimum',
};
const STORE_TYPE: ErrorRule<NameField> = {
  field: 'type',
  messageKey: 'configure.customers-suppliers.error.store-type',
};
const SUPPLYING_STORE: ErrorRule<NameField> = {
  field: 'form',
  messageKey: 'configure.customers-suppliers.error.supplying-store-not-found',
};
const CURRENCY: ErrorRule<NameField> = {
  field: 'currencyId',
  messageKey: 'configure.customers-suppliers.error.currency-not-found',
};

export const INSERT_NAME_RULES: Record<
  ErrorTypename<InsertCentralNameResult['centralServer']['name']['insertName']>,
  ErrorRule<NameField>
> = {
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.customers-suppliers.error.already-exists',
  },
  CentralNameCodeRequired: CODE_REQUIRED,
  CentralNameNameRequired: NAME_REQUIRED,
  UniqueValueViolation: CODE_TAKEN,
  CentralNameProtected: PROTECTED,
  CentralNameInvalidCustomData: INVALID_CUSTOM_DATA,
  CentralNameFreightFactorBelowMinimum: FREIGHT_FACTOR,
  CentralNameStoreType: STORE_TYPE,
  CentralNameSupplyingStoreNotFound: SUPPLYING_STORE,
  CentralNameCurrencyNotFound: CURRENCY,
};

export const UPDATE_NAME_RULES: Record<
  ErrorTypename<UpdateCentralNameResult['centralServer']['name']['updateName']>,
  ErrorRule<NameField>
> = {
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.customers-suppliers.error.not-found',
  },
  CentralNameCodeRequired: CODE_REQUIRED,
  CentralNameNameRequired: NAME_REQUIRED,
  UniqueValueViolation: CODE_TAKEN,
  CentralNameProtected: PROTECTED,
  CentralNameInvalidCustomData: INVALID_CUSTOM_DATA,
  CentralNameFreightFactorBelowMinimum: FREIGHT_FACTOR,
  CentralNameStoreType: STORE_TYPE,
  // Never sent (detailsUpdate leaves a store's code, name and type out), but
  // a store made since the page loaded would hit it: about the whole card.
  CentralNameIsStore: {
    field: 'form',
    messageKey: 'configure.customers-suppliers.error.is-store',
  },
  CentralNameSupplyingStoreNotFound: SUPPLYING_STORE,
  CentralNameCurrencyNotFound: CURRENCY,
};

export const VISIBILITY_RULES: Record<
  ErrorTypename<
    SetCentralNameVisibilityResult['centralServer']['name']['setNameVisibility']
  >,
  ErrorRule<never>
> = {
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.customers-suppliers.error.join-duplicate',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.customers-suppliers.error.not-found',
  },
  CentralNameProtected: { field: 'form', messageKey: PROTECTED.messageKey },
  CentralNameStoresNotFound: {
    field: 'form',
    messageKey: 'configure.customers-suppliers.error.stores-not-found',
  },
  CentralNameDeleted: {
    field: 'form',
    messageKey: 'configure.customers-suppliers.error.deleted',
  },
  CentralNameStoreJoinDuplicate: {
    field: 'form',
    messageKey: 'configure.customers-suppliers.error.join-duplicate',
  },
};

export const insertNameOutcome = (
  result: GraphqlResult<InsertCentralNameResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.name.insertName,
    INSERT_NAME_RULES
  );

export const updateNameOutcome = (
  result: GraphqlResult<UpdateCentralNameResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.name.updateName,
    UPDATE_NAME_RULES
  );

export const visibilityOutcome = (
  result: GraphqlResult<SetCentralNameVisibilityResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.name.setNameVisibility,
    VISIBILITY_RULES
  );

/** What a delete comes back as. A name in use is refused with the server's
 *  own description of what uses it, which the screen shows. */
export type DeleteOutcome =
  | { kind: 'deleted' }
  | { kind: 'in-use'; description: string }
  | { kind: 'rejected'; messageKey: LocaleKey }
  | { kind: 'rejected-unknown'; description: string }
  | { kind: 'failed' };

export const deleteNameOutcome = (
  result: GraphqlResult<DeleteCentralNameResult>
): DeleteOutcome => {
  if (result.kind !== 'success') return { kind: 'failed' };
  const answer = result.data.centralServer.name.deleteName;
  if (answer.__typename === 'DeleteResponse') return { kind: 'deleted' };
  const { error } = answer;
  switch (error.__typename) {
    case 'CentralNameInUse':
      return { kind: 'in-use', description: error.description };
    case 'CentralNameProtected':
      return { kind: 'rejected', messageKey: PROTECTED.messageKey };
    case 'RecordNotFound':
      return {
        kind: 'rejected',
        messageKey: 'configure.customers-suppliers.error.not-found',
      };
    default:
      return { kind: 'rejected-unknown', description: error.description };
  }
};
