import type { GraphqlResult } from '@/api/graphql';
import type { LocaleKey } from '@/intl';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralItemPickersResult,
  CentralItemRecordFragment,
  CentralItemsResult,
  CentralItemsVariables,
  InsertCentralItemResult,
  InsertCentralItemVariables,
  UpdateCentralItemResult,
  UpdateCentralItemVariables,
} from './items.generated';

/*
 * Configure › Items — the list's and the item page's logic, pure so it is
 * pinned by tests (itemEditor.test.ts): what the list asks the server for,
 * what Add item sends, what each card of the item page sends (only what
 * changed), and where each rule the server can name shows its message.
 */

export type CentralItem = CentralItemRecordFragment;
export type ItemListRow =
  CentralItemsResult['centralServer']['item']['items']['nodes'][number];
export type ItemType = CentralItem['type'];
export type VenCategory = CentralItem['venCategory'];
type Pickers = CentralItemPickersResult['centralServer'];
export type UnitOption = Pickers['unit']['units']['nodes'][number];

export const ITEM_TYPES: ItemType[] = ['STOCK', 'NON_STOCK', 'SERVICE'];
export const ITEM_TYPE_LABEL: Record<ItemType, LocaleKey> = {
  STOCK: 'configure.items.type-stock',
  NON_STOCK: 'configure.items.type-non-stock',
  SERVICE: 'configure.items.type-service',
};

export const VEN_CATEGORIES: VenCategory[] = ['NOT_ASSIGNED', 'V', 'E', 'N'];
export const VEN_LABEL: Record<VenCategory, LocaleKey> = {
  NOT_ASSIGNED: 'report.ven-none',
  V: 'report.ven-vital',
  E: 'report.ven-essential',
  N: 'report.ven-necessary',
};

// ── The list ───────────────────────────────────────────────────────────

/** The list's filter chips. `null` is FilterBar's "added but empty". */
export type ItemsListFilter = {
  codeOrName?: string | null;
  type?: ItemType | null;
  status?: 'active' | 'inactive' | null;
};

export type ItemsSortKey = 'code' | 'name';

export type ItemsListState = {
  filter: ItemsListFilter;
  sort: { key: ItemsSortKey; desc: boolean };
  offset: number;
  first: number;
};

/** The chips on the list's filter bar → the server's item filter. A chip
 *  added but left empty asks for nothing. */
export const wireFilter = (
  filter: ItemsListFilter
): NonNullable<CentralItemsVariables['filter']> => {
  const wire: NonNullable<CentralItemsVariables['filter']> = {};
  const search = filter.codeOrName?.trim();
  if (search) wire.codeOrName = search;
  if (filter.type) wire.type = filter.type;
  if (filter.status) wire.isActive = filter.status === 'active';
  return wire;
};

export const listVariables = (
  storeId: string,
  state: ItemsListState
): CentralItemsVariables => ({
  storeId,
  page: { first: state.first, offset: state.offset },
  filter: wireFilter(state.filter),
  sort: { key: state.sort.key, desc: state.sort.desc },
});

/** Units offered for an item: the active ones in their order, plus the
 *  item's own unit if that has since been made inactive. */
export const unitOptions = (
  units: readonly UnitOption[],
  currentUnitId?: string | null
): UnitOption[] =>
  units
    .filter(unit => unit.isActive || unit.id === currentUnitId)
    .sort((a, b) => a.index - b.index || a.name.localeCompare(b.name));

// ── Fields and rules ───────────────────────────────────────────────────

/** The fields an item rule's message can go beside. */
export type ItemField =
  | 'code'
  | 'name'
  | 'unitId'
  | 'type'
  | 'isActive'
  | 'defaultPackSize'
  | 'isVaccine'
  | 'vaccineDoses'
  | 'volumePerPack'
  | 'restrictedLocationTypeId';

type InsertItemResponse =
  InsertCentralItemResult['centralServer']['item']['insertItem'];
type UpdateItemResponse =
  UpdateCentralItemResult['centralServer']['item']['updateItem'];

/** Where each rule the server can name shows its message. Insert and update
 *  answer from the same union, so one table serves both. */
export const ITEM_RULES: Record<
  ErrorTypename<InsertItemResponse | UpdateItemResponse>,
  ErrorRule<ItemField>
> = {
  CentralItemCodeRequired: {
    field: 'code',
    messageKey: 'configure.items.error-code-required',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.items.error-code-taken',
  },
  CentralItemNameRequired: {
    field: 'name',
    messageKey: 'configure.items.error-name-required',
  },
  CentralUnitDoesNotExist: {
    field: 'unitId',
    messageKey: 'configure.items.error-unit-missing',
  },
  CentralItemDefaultPackSizeBelowOne: {
    field: 'defaultPackSize',
    messageKey: 'configure.items.error-pack-size-below-one',
  },
  CentralItemNegativeVaccineDoses: {
    field: 'vaccineDoses',
    messageKey: 'configure.items.error-negative-doses',
  },
  CentralItemDosesOnNonVaccine: {
    field: 'isVaccine',
    messageKey: 'configure.items.error-doses-on-non-vaccine',
  },
  CentralItemNegativeVolumePerPack: {
    field: 'volumePerPack',
    messageKey: 'configure.items.error-negative-volume',
  },
  CentralLocationTypeDoesNotExist: {
    field: 'restrictedLocationTypeId',
    messageKey: 'configure.items.error-location-type-missing',
  },
  CentralItemHasOpenStockIn: {
    field: 'isActive',
    messageKey: 'configure.items.error-open-stock-in',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.items.error-already-exists',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.items.error-not-found',
  },
};

export const insertItemOutcome = (
  result: GraphqlResult<InsertCentralItemResult>
) =>
  saveOutcome(result, data => data.centralServer.item.insertItem, ITEM_RULES);

export const updateItemOutcome = (
  result: GraphqlResult<UpdateCentralItemResult>
) =>
  saveOutcome(result, data => data.centralServer.item.updateItem, ITEM_RULES);

// ── Add item ───────────────────────────────────────────────────────────

export type AddItemDraft = {
  id: string;
  code: string;
  name: string;
  unitId: string | null;
  type: ItemType;
  defaultPackSize: number | undefined;
};

export const newAddItemDraft = (id: string): AddItemDraft => ({
  id,
  code: '',
  name: '',
  unitId: null,
  type: 'STOCK',
  defaultPackSize: 1,
});

/** Save is offered once there is a code, a name and a pack size. The server
 *  checks each too, and its answer shows beside the field. */
export const canAddItem = (draft: AddItemDraft): boolean =>
  draft.code.trim().length > 0 &&
  draft.name.trim().length > 0 &&
  draft.defaultPackSize !== undefined;

export const addItemInput = (
  draft: AddItemDraft
): InsertCentralItemVariables['input'] => ({
  id: draft.id,
  code: draft.code.trim(),
  name: draft.name.trim(),
  unitId: draft.unitId,
  type: draft.type,
  defaultPackSize: draft.defaultPackSize ?? 1,
});

// ── The Details card ───────────────────────────────────────────────────

export type DetailsDraft = {
  code: string;
  name: string;
  unitId: string | null;
  isActive: boolean;
};

export const DETAILS_FIELDS: ItemField[] = [
  'code',
  'name',
  'unitId',
  'type',
  'isActive',
];

export const detailsDraft = (item: CentralItem): DetailsDraft => ({
  code: item.code,
  name: item.name,
  unitId: item.unitId,
  isActive: item.isActive,
});

export const canSaveDetails = (draft: DetailsDraft): boolean =>
  draft.code.trim().length > 0 && draft.name.trim().length > 0;

/** The update the Details card sends: only what changed, so a save never
 *  overwrites a field another card (or another admin) changed. */
export const detailsInput = (
  item: CentralItem,
  draft: DetailsDraft
): UpdateCentralItemVariables['input'] => {
  const input: UpdateCentralItemVariables['input'] = { id: item.id };
  const code = draft.code.trim();
  if (code !== item.code) input.code = code;
  const name = draft.name.trim();
  if (name !== item.name) input.name = name;
  if (draft.unitId !== item.unitId) input.unitId = { value: draft.unitId };
  if (draft.isActive !== item.isActive) input.isActive = draft.isActive;
  return input;
};

// ── The Packaging & storage card ───────────────────────────────────────

export type PackagingDraft = {
  defaultPackSize: number | undefined;
  strength: string;
  volumePerPack: number | undefined;
  restrictedLocationTypeId: string | null;
  isVaccine: boolean;
  vaccineDoses: number | undefined;
  venCategory: VenCategory;
  universalCode: string;
};

export const PACKAGING_FIELDS: ItemField[] = [
  'defaultPackSize',
  'volumePerPack',
  'restrictedLocationTypeId',
  'isVaccine',
  'vaccineDoses',
];

export const packagingDraft = (item: CentralItem): PackagingDraft => ({
  defaultPackSize: item.defaultPackSize,
  strength: item.strength ?? '',
  volumePerPack: item.volumePerPack,
  restrictedLocationTypeId: item.restrictedLocationTypeId,
  isVaccine: item.isVaccine,
  vaccineDoses: item.vaccineDoses,
  venCategory: item.venCategory,
  universalCode: item.universalCode ?? '',
});

export const canSavePackaging = (draft: PackagingDraft): boolean =>
  draft.defaultPackSize !== undefined;

/** A blank text is no value. */
const textOrNull = (value: string): string | null =>
  value.trim() ? value.trim() : null;

/** The update the Packaging card sends: only what changed. An item that
 *  stops being a vaccine has its doses cleared with it — only a vaccine has
 *  doses (the server refuses the change otherwise). */
export const packagingInput = (
  item: CentralItem,
  draft: PackagingDraft
): UpdateCentralItemVariables['input'] => {
  const input: UpdateCentralItemVariables['input'] = { id: item.id };
  if (
    draft.defaultPackSize !== undefined &&
    draft.defaultPackSize !== item.defaultPackSize
  )
    input.defaultPackSize = draft.defaultPackSize;
  const strength = textOrNull(draft.strength);
  if (strength !== (item.strength ?? null))
    input.strength = { value: strength };
  const volumePerPack = draft.volumePerPack ?? 0;
  if (volumePerPack !== item.volumePerPack) input.volumePerPack = volumePerPack;
  if (draft.restrictedLocationTypeId !== item.restrictedLocationTypeId)
    input.restrictedLocationTypeId = { value: draft.restrictedLocationTypeId };
  if (draft.isVaccine !== item.isVaccine) input.isVaccine = draft.isVaccine;
  const doses = draft.isVaccine ? (draft.vaccineDoses ?? 0) : 0;
  if (doses !== item.vaccineDoses) input.vaccineDoses = doses;
  if (draft.venCategory !== item.venCategory)
    input.venCategory = draft.venCategory;
  const universalCode = textOrNull(draft.universalCode);
  if (universalCode !== (item.universalCode ?? null))
    input.universalCode = { value: universalCode };
  return input;
};

/** Whether an update input changes anything beyond naming the item. */
export const changesSomething = (input: { id: string }): boolean =>
  Object.keys(input).length > 1;

/** Where a rejected card save shows its message: beside one of the card's
 *  own fields, or — for a rule about the whole item, or a field the card does
 *  not show — in its banner. */
export const placeInCard = <F extends string>(
  field: string,
  cardFields: readonly F[]
): F | 'form' => cardFields.find(own => own === field) ?? 'form';
