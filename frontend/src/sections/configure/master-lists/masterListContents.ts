import type { GraphqlResult } from '@/api/graphql';
import type {
  ErrorRule,
  ErrorTypename,
  SaveOutcome,
} from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralMasterListLinesResult,
  CentralMasterListLinesVariables,
  CentralMasterListNameJoinsResult,
  DeleteCentralMasterListLineResult,
  DeleteCentralMasterListNameJoinResult,
  InsertCentralMasterListLineResult,
  InsertCentralMasterListLineVariables,
  InsertCentralMasterListNameJoinResult,
  InsertCentralMasterListNameJoinVariables,
  MasterListStoreOptionsResult,
  UpdateCentralMasterListLineResult,
  UpdateCentralMasterListLineVariables,
} from './masterLists.generated';

/*
 * Configure › Master lists › a list — what is on it: its lines (the items,
 * each with a price per unit) and its joins (the stores it is visible to).
 * Pure, pinned by masterListContents.test.ts: the lines query's variables,
 * what each change sends, which stores the picker offers, and where each rule
 * the server can name shows its message.
 */

export type MasterListLine =
  CentralMasterListLinesResult['centralServer']['masterList']['masterListLines']['nodes'][number];
export type MasterListNameJoin =
  CentralMasterListNameJoinsResult['centralServer']['masterList']['masterListNameJoins']['nodes'][number];
export type StoreOption =
  MasterListStoreOptionsResult['centralServer']['store']['stores']['nodes'][number];

export type LineSortKey = NonNullable<
  CentralMasterListLinesVariables['sort']
>['key'];

/** What the Items card shows: a page of lines, searched and sorted. */
export interface LinesView {
  search: string;
  sort: { key: LineSortKey; desc: boolean };
  offset: number;
  pageSize: number;
}

export const LINES_PAGE_SIZE = 20;

export const initialLinesView = (): LinesView => ({
  search: '',
  sort: { key: 'name', desc: false },
  offset: 0,
  pageSize: LINES_PAGE_SIZE,
});

/** The lines query's variables: the server searches, sorts and pages. */
export const linesVariables = (
  storeId: string,
  masterListId: string,
  view: LinesView
): CentralMasterListLinesVariables => ({
  storeId,
  masterListId,
  page: { first: view.pageSize, offset: view.offset },
  filter: view.search.trim() ? { itemCodeOrName: view.search.trim() } : null,
  sort: { key: view.sort.key, desc: view.sort.desc },
});

/** After a line is removed, a page left empty steps back one page. */
export const offsetAfterRemoval = (view: LinesView, total: number): number => {
  const remaining = Math.max(total - 1, 0);
  return view.offset >= remaining && view.offset > 0
    ? Math.max(view.offset - view.pageSize, 0)
    : view.offset;
};

// ── Lines ───────────────────────────────────────────────────────────────

export const insertLineInput = (
  id: string,
  masterListId: string,
  itemId: string
): InsertCentralMasterListLineVariables['input'] => ({
  id,
  masterListId,
  itemId,
});

/** A line's new price, or undefined when it is unchanged (nothing to send).
 *  A cleared price is sent as `{ value: null }`. */
export const updateLinePriceInput = (
  line: MasterListLine,
  price: number | undefined
): UpdateCentralMasterListLineVariables['input'] | undefined => {
  const value = price ?? null;
  return value === (line.pricePerUnit ?? null)
    ? undefined
    : { id: line.id, pricePerUnit: { value } };
};

/** Where a line rule's message goes: beside the item picker, beside the
 *  price, or the Items card's banner. */
export type LineField = 'item' | 'price';

export const INSERT_LINE_RULES: Record<
  ErrorTypename<
    InsertCentralMasterListLineResult['centralServer']['masterList']['insertMasterListLine']
  >,
  ErrorRule<LineField>
> = {
  CentralMasterListLineDuplicate: {
    field: 'item',
    messageKey: 'configure.master-lists.error.item-already-on-list',
  },
  ForeignKeyError: {
    field: 'item',
    messageKey: 'configure.master-lists.error.item-not-found',
  },
  CentralMasterListLineNegativePrice: {
    field: 'price',
    messageKey: 'configure.master-lists.error.negative-price',
  },
  CentralMasterListNotFound: {
    field: 'form',
    messageKey: 'configure.master-lists.error.not-found',
  },
  CentralMasterListProtected: {
    field: 'form',
    messageKey: 'configure.master-lists.error.protected',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.master-lists.error.line-already-exists',
  },
};

export const UPDATE_LINE_RULES: Record<
  ErrorTypename<
    UpdateCentralMasterListLineResult['centralServer']['masterList']['updateMasterListLine']
  >,
  ErrorRule<LineField>
> = {
  CentralMasterListLineNegativePrice: {
    field: 'price',
    messageKey: 'configure.master-lists.error.negative-price',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.master-lists.error.line-not-found',
  },
};

export const DELETE_LINE_RULES: Record<
  ErrorTypename<
    DeleteCentralMasterListLineResult['centralServer']['masterList']['deleteMasterListLine']
  >,
  ErrorRule<LineField>
> = {
  CentralMasterListProtected: {
    field: 'form',
    messageKey: 'configure.master-lists.error.protected',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.master-lists.error.line-not-found',
  },
};

export const insertLineOutcome = (
  result: GraphqlResult<InsertCentralMasterListLineResult>
): SaveOutcome<LineField> =>
  saveOutcome(
    result,
    data => data.centralServer.masterList.insertMasterListLine,
    INSERT_LINE_RULES
  );

export const updateLineOutcome = (
  result: GraphqlResult<UpdateCentralMasterListLineResult>
): SaveOutcome<LineField> =>
  saveOutcome(
    result,
    data => data.centralServer.masterList.updateMasterListLine,
    UPDATE_LINE_RULES
  );

export const deleteLineOutcome = (
  result: GraphqlResult<DeleteCentralMasterListLineResult>
): SaveOutcome<LineField> =>
  saveOutcome(
    result,
    data => data.centralServer.masterList.deleteMasterListLine,
    DELETE_LINE_RULES
  );

// ── Joins ───────────────────────────────────────────────────────────────

/** The stores the picker offers: every store whose name the list is not
 *  already joined to, by code. (A join to a name that is not a store is shown
 *  in the list, never offered here.) */
export const storesToOffer = (
  stores: readonly StoreOption[],
  joins: readonly MasterListNameJoin[]
): StoreOption[] => {
  const joined = new Set(joins.map(join => join.nameId));
  return stores
    .filter(store => !joined.has(store.nameId))
    .sort((a, b) => a.code.localeCompare(b.code));
};

export const insertJoinInput = (
  id: string,
  masterListId: string,
  nameId: string
): InsertCentralMasterListNameJoinVariables['input'] => ({
  id,
  masterListId,
  nameId,
});

/** Joins have one field, the store picked. */
export type JoinField = 'store';

export const INSERT_JOIN_RULES: Record<
  ErrorTypename<
    InsertCentralMasterListNameJoinResult['centralServer']['masterList']['insertMasterListNameJoin']
  >,
  ErrorRule<JoinField>
> = {
  CentralMasterListNameJoinDuplicate: {
    field: 'store',
    messageKey: 'configure.master-lists.error.store-already-joined',
  },
  CentralMasterListNameNotFound: {
    field: 'store',
    messageKey: 'configure.master-lists.error.name-not-found',
  },
  CentralMasterListNameDeleted: {
    field: 'store',
    messageKey: 'configure.master-lists.error.name-deleted',
  },
  CentralMasterListNameIsPatient: {
    field: 'store',
    messageKey: 'configure.master-lists.error.name-is-patient',
  },
  CentralMasterListNameIsSystemName: {
    field: 'store',
    messageKey: 'configure.master-lists.error.name-is-system',
  },
  CentralMasterListNotFound: {
    field: 'form',
    messageKey: 'configure.master-lists.error.not-found',
  },
  CentralMasterListProtected: {
    field: 'form',
    messageKey: 'configure.master-lists.error.protected',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.master-lists.error.join-already-exists',
  },
};

export const DELETE_JOIN_RULES: Record<
  ErrorTypename<
    DeleteCentralMasterListNameJoinResult['centralServer']['masterList']['deleteMasterListNameJoin']
  >,
  ErrorRule<JoinField>
> = {
  CentralMasterListNameIsPatient: {
    field: 'form',
    messageKey: 'configure.master-lists.error.name-is-patient',
  },
  CentralMasterListNameIsSystemName: {
    field: 'form',
    messageKey: 'configure.master-lists.error.name-is-system',
  },
  CentralMasterListProtected: {
    field: 'form',
    messageKey: 'configure.master-lists.error.protected',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.master-lists.error.join-not-found',
  },
};

export const insertJoinOutcome = (
  result: GraphqlResult<InsertCentralMasterListNameJoinResult>
): SaveOutcome<JoinField> =>
  saveOutcome(
    result,
    data => data.centralServer.masterList.insertMasterListNameJoin,
    INSERT_JOIN_RULES
  );

export const deleteJoinOutcome = (
  result: GraphqlResult<DeleteCentralMasterListNameJoinResult>
): SaveOutcome<JoinField> =>
  saveOutcome(
    result,
    data => data.centralServer.masterList.deleteMasterListNameJoin,
    DELETE_JOIN_RULES
  );
