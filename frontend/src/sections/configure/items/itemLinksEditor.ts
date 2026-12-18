import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  AssignCentralItemCategoryResult,
  CentralItemStoreJoinsResult,
  DeleteCentralItemDirectionResult,
  DeleteCentralItemStoreJoinResult,
  InsertCentralItemDirectionResult,
  InsertCentralItemDirectionVariables,
  InsertCentralItemStoreJoinResult,
  InsertCentralItemStoreJoinVariables,
  InsertCentralItemWarningJoinResult,
  InsertCentralItemWarningJoinVariables,
  UnassignCentralItemCategoryResult,
  UpdateCentralItemDirectionResult,
  UpdateCentralItemDirectionVariables,
  UpdateCentralItemStoreJoinResult,
  UpdateCentralItemStoreJoinVariables,
  UpdateCentralItemWarningJoinResult,
  UpdateCentralItemWarningJoinVariables,
} from './itemLinks.generated';
import type {
  CentralItemPickersResult,
  CentralItemRecordFragment,
} from './items.generated';

/*
 * Configure › Items › an item — the logic of the cards for what hangs off an
 * item (categories, warnings, directions, each store's settings), pure so it
 * is pinned by tests (itemLinksEditor.test.ts). Each is its own record on the
 * server, saved by its own mutation.
 */

type Pickers = CentralItemPickersResult['centralServer'];
export type CategoryOption =
  Pickers['itemCategory']['categories']['nodes'][number];
export type WarningOption = Pickers['itemWarning']['warnings']['nodes'][number];
export type StoreOption = Pickers['store']['stores']['nodes'][number];
export type ItemWarning = CentralItemRecordFragment['warnings'][number];
export type ItemDirection = CentralItemRecordFragment['directions'][number];
export type ItemStoreJoin =
  CentralItemStoreJoinsResult['centralServer']['itemStoreJoin']['itemStoreJoins']['nodes'][number];

// ── Categories ─────────────────────────────────────────────────────────

/** The categories an item can be put in: those not deleted, plus any the item
 *  is already in (a deleted category stays on the items in it). */
export const categoryOptions = (
  categories: readonly CategoryOption[],
  assignedIds: readonly string[]
): CategoryOption[] =>
  categories.filter(
    category => !category.isDeleted || assignedIds.includes(category.id)
  );

/** What saving the Categories card does: assign the new ones, unassign the
 *  ones taken out. */
export const categoryChanges = (
  assignedIds: readonly string[],
  wantedIds: readonly string[]
): { assign: string[]; unassign: string[] } => ({
  assign: wantedIds.filter(id => !assignedIds.includes(id)),
  unassign: assignedIds.filter(id => !wantedIds.includes(id)),
});

export type CategoryField = 'categories';

type CategoryResponse =
  | AssignCentralItemCategoryResult['centralServer']['itemCategory']['assignItemCategory']
  | UnassignCentralItemCategoryResult['centralServer']['itemCategory']['unassignItemCategory'];

export const CATEGORY_RULES: Record<
  ErrorTypename<CategoryResponse>,
  ErrorRule<CategoryField>
> = {
  CentralCategoryDoesNotExist: {
    field: 'categories',
    messageKey: 'configure.items.error-category-missing',
  },
  CentralItemDoesNotExist: {
    field: 'form',
    messageKey: 'configure.items.error-not-found',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.items.error-not-found',
  },
};

export const assignCategoryOutcome = (
  result: GraphqlResult<AssignCentralItemCategoryResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemCategory.assignItemCategory,
    CATEGORY_RULES
  );

export const unassignCategoryOutcome = (
  result: GraphqlResult<UnassignCentralItemCategoryResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemCategory.unassignItemCategory,
    CATEGORY_RULES
  );

// ── Warnings ───────────────────────────────────────────────────────────

/** One row of the Warnings card's editor: a warning on the item (with the
 *  join's id) or one being attached (no id yet). */
export type WarningRow = {
  /** The join's id; undefined for a warning not yet attached. */
  joinId?: string;
  warningId: string;
  priority: boolean;
};

export const warningRows = (warnings: readonly ItemWarning[]): WarningRow[] =>
  warnings.map(warning => ({
    joinId: warning.id,
    warningId: warning.warningId,
    priority: warning.priority,
  }));

/** The warnings that can still be attached: those not on the item yet. */
export const attachableWarnings = (
  warnings: readonly WarningOption[],
  rows: readonly WarningRow[]
): WarningOption[] =>
  warnings.filter(warning => !rows.some(row => row.warningId === warning.id));

/** What saving the Warnings card does: attach each new warning, and change
 *  the priority of each one whose priority changed. */
export const warningChanges = (
  itemId: string,
  saved: readonly ItemWarning[],
  rows: readonly WarningRow[],
  newId: () => string
): {
  inserts: InsertCentralItemWarningJoinVariables['input'][];
  updates: UpdateCentralItemWarningJoinVariables['input'][];
} => ({
  inserts: rows
    .filter(row => row.joinId === undefined)
    .map(row => ({
      id: newId(),
      itemId,
      warningId: row.warningId,
      priority: row.priority,
    })),
  updates: rows.flatMap(row => {
    const before = saved.find(warning => warning.id === row.joinId);
    return before && before.priority !== row.priority
      ? [{ id: before.id, priority: row.priority }]
      : [];
  }),
});

export type WarningField = 'warnings';

type WarningResponse =
  | InsertCentralItemWarningJoinResult['centralServer']['itemWarning']['insertItemWarningJoin']
  | UpdateCentralItemWarningJoinResult['centralServer']['itemWarning']['updateItemWarningJoin'];

export const WARNING_RULES: Record<
  ErrorTypename<WarningResponse>,
  ErrorRule<WarningField>
> = {
  CentralItemAlreadyHasWarning: {
    field: 'warnings',
    messageKey: 'configure.items.error-warning-already-on-item',
  },
  CentralWarningDoesNotExist: {
    field: 'warnings',
    messageKey: 'configure.items.error-warning-missing',
  },
  CentralItemDoesNotExist: {
    field: 'form',
    messageKey: 'configure.items.error-not-found',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.items.error-warning-already-on-item',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.items.error-not-found',
  },
};

export const insertWarningOutcome = (
  result: GraphqlResult<InsertCentralItemWarningJoinResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemWarning.insertItemWarningJoin,
    WARNING_RULES
  );

export const updateWarningOutcome = (
  result: GraphqlResult<UpdateCentralItemWarningJoinResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemWarning.updateItemWarningJoin,
    WARNING_RULES
  );

// ── Directions ─────────────────────────────────────────────────────────

export type DirectionDraft = { directions: string; priority: number };

/** A new direction goes after the item's last one. */
export const nextDirectionPriority = (
  directions: readonly ItemDirection[]
): number =>
  directions.reduce((max, direction) => Math.max(max, direction.priority), 0) +
  1;

export const canSaveDirection = (draft: DirectionDraft): boolean =>
  draft.directions.trim().length > 0;

export const directionInsertInput = (
  id: string,
  itemId: string,
  draft: DirectionDraft
): InsertCentralItemDirectionVariables['input'] => ({
  id,
  itemId,
  directions: draft.directions.trim(),
  priority: draft.priority,
});

/** An edit sends only what changed. */
export const directionUpdateInput = (
  saved: ItemDirection,
  draft: DirectionDraft
): UpdateCentralItemDirectionVariables['input'] => {
  const input: UpdateCentralItemDirectionVariables['input'] = { id: saved.id };
  const text = draft.directions.trim();
  if (text !== saved.directions) input.directions = text;
  if (draft.priority !== saved.priority) input.priority = draft.priority;
  return input;
};

export type DirectionField = 'directions' | 'priority';

type DirectionResponse =
  | InsertCentralItemDirectionResult['centralServer']['itemDirection']['insertItemDirection']
  | UpdateCentralItemDirectionResult['centralServer']['itemDirection']['updateItemDirection']
  | DeleteCentralItemDirectionResult['centralServer']['itemDirection']['deleteItemDirection'];

export const DIRECTION_RULES: Record<
  ErrorTypename<DirectionResponse>,
  ErrorRule<DirectionField>
> = {
  CentralItemDirectionTextRequired: {
    field: 'directions',
    messageKey: 'configure.items.error-direction-required',
  },
  CentralItemDoesNotExist: {
    field: 'form',
    messageKey: 'configure.items.error-not-found',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.items.error-direction-already-exists',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.items.error-direction-not-found',
  },
};

export const insertDirectionOutcome = (
  result: GraphqlResult<InsertCentralItemDirectionResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemDirection.insertItemDirection,
    DIRECTION_RULES
  );

export const updateDirectionOutcome = (
  result: GraphqlResult<UpdateCentralItemDirectionResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemDirection.updateItemDirection,
    DIRECTION_RULES
  );

export const deleteDirectionOutcome = (
  result: GraphqlResult<DeleteCentralItemDirectionResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemDirection.deleteItemDirection,
    DIRECTION_RULES
  );

// ── Store settings ─────────────────────────────────────────────────────

export type StoreJoinDraft = {
  /** The store the settings are for (chosen when adding; fixed after). */
  storeId: string | null;
  defaultSellPricePerPack: number | undefined;
  margin: number | undefined;
  ignoreForOrders: boolean;
};

export const newStoreJoinDraft = (): StoreJoinDraft => ({
  storeId: null,
  defaultSellPricePerPack: 0,
  margin: 0,
  ignoreForOrders: false,
});

export const storeJoinDraft = (join: ItemStoreJoin): StoreJoinDraft => ({
  storeId: join.storeId,
  defaultSellPricePerPack: join.defaultSellPricePerPack,
  margin: join.margin,
  ignoreForOrders: join.ignoreForOrders,
});

/** The stores settings can be added for: those with none for this item yet. */
export const storesWithoutSettings = (
  stores: readonly StoreOption[],
  joins: readonly ItemStoreJoin[]
): StoreOption[] =>
  stores.filter(store => !joins.some(join => join.storeId === store.id));

export const canSaveStoreJoin = (draft: StoreJoinDraft): boolean =>
  draft.storeId !== null;

export const storeJoinInsertInput = (
  id: string,
  itemId: string,
  draft: StoreJoinDraft
): InsertCentralItemStoreJoinVariables['input'] => ({
  id,
  itemId,
  // canSaveStoreJoin holds this back until a store is chosen.
  storeId: draft.storeId ?? '',
  defaultSellPricePerPack: draft.defaultSellPricePerPack ?? 0,
  margin: draft.margin ?? 0,
  ignoreForOrders: draft.ignoreForOrders,
});

/** An edit sends only what changed. */
export const storeJoinUpdateInput = (
  saved: ItemStoreJoin,
  draft: StoreJoinDraft
): UpdateCentralItemStoreJoinVariables['input'] => {
  const input: UpdateCentralItemStoreJoinVariables['input'] = { id: saved.id };
  const price = draft.defaultSellPricePerPack ?? 0;
  if (price !== saved.defaultSellPricePerPack)
    input.defaultSellPricePerPack = price;
  const margin = draft.margin ?? 0;
  if (margin !== saved.margin) input.margin = margin;
  if (draft.ignoreForOrders !== saved.ignoreForOrders)
    input.ignoreForOrders = draft.ignoreForOrders;
  return input;
};

export type StoreJoinField = 'storeId' | 'defaultSellPricePerPack';

type StoreJoinResponse =
  | InsertCentralItemStoreJoinResult['centralServer']['itemStoreJoin']['insertItemStoreJoin']
  | UpdateCentralItemStoreJoinResult['centralServer']['itemStoreJoin']['updateItemStoreJoin']
  | DeleteCentralItemStoreJoinResult['centralServer']['itemStoreJoin']['deleteItemStoreJoin'];

export const STORE_JOIN_RULES: Record<
  ErrorTypename<StoreJoinResponse>,
  ErrorRule<StoreJoinField>
> = {
  CentralItemStoreDoesNotExist: {
    field: 'storeId',
    messageKey: 'configure.items.error-store-missing',
  },
  CentralItemStoreJoinDuplicate: {
    field: 'storeId',
    messageKey: 'configure.items.error-store-already-set',
  },
  CentralItemStoreJoinNegativePrice: {
    field: 'defaultSellPricePerPack',
    messageKey: 'configure.items.error-negative-price',
  },
  // This pass does not set a default location, so a rule about one can only
  // be about the location already saved: the banner says so.
  CentralItemStoreJoinLocationInAnotherStore: {
    field: 'form',
    messageKey: 'configure.items.error-location-in-another-store',
  },
  CentralLocationDoesNotExist: {
    field: 'form',
    messageKey: 'configure.items.error-location-missing',
  },
  CentralItemDoesNotExist: {
    field: 'form',
    messageKey: 'configure.items.error-not-found',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.items.error-store-already-set',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.items.error-store-settings-not-found',
  },
};

export const insertStoreJoinOutcome = (
  result: GraphqlResult<InsertCentralItemStoreJoinResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemStoreJoin.insertItemStoreJoin,
    STORE_JOIN_RULES
  );

export const updateStoreJoinOutcome = (
  result: GraphqlResult<UpdateCentralItemStoreJoinResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemStoreJoin.updateItemStoreJoin,
    STORE_JOIN_RULES
  );

export const deleteStoreJoinOutcome = (
  result: GraphqlResult<DeleteCentralItemStoreJoinResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemStoreJoin.deleteItemStoreJoin,
    STORE_JOIN_RULES
  );
