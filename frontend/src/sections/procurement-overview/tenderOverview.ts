import { exportDate, t } from '@/intl';
import type { LocaleKey } from '@/intl';
import { stripEmpty } from '@/typeHelpers';
import { tenderStatusLabel } from '../procurement/frame/tenderStatus';
import {
  methodText,
  sourcingTypeText,
  termText,
} from '../procurement/frame/tenderDetails';
import type {
  TenderRowFragment,
  TendersVariables,
} from './list/tenders.generated';

// Pure logic behind the tenders list (spec/procurement/overview S1): how the
// URL state becomes the query, how a row's method, sourcing and term read, and
// when the bulk Delete is open. t()-free where it can be, so node vitest covers
// it directly; the few functions that translate take their words from the
// catalogue and are tested through the keys.

export type TenderStatus = TenderRowFragment['status'];
export type TenderFilter = NonNullable<TendersVariables['filter']>;
export type TenderSort = NonNullable<TendersVariables['sort']>;
export type TenderSortKey = TenderSort[number]['key'];
export type TenderAttention = NonNullable<TenderFilter['attention']>;

/** The attention filter's two values, in the order the filter offers them. */
export const TENDER_ATTENTIONS: readonly TenderAttention[] = [
  'APPROACHING_EXPIRY',
  'DUE_FOR_FINALISING',
];

const ATTENTION_KEY: Record<TenderAttention, LocaleKey> = {
  APPROACHING_EXPIRY: 'tender.overview.attention-approaching-expiry',
  DUE_FOR_FINALISING: 'tender.overview.attention-due-for-finalising',
};

export const tenderAttentionLabel = (attention: TenderAttention): string =>
  t(ATTENTION_KEY[attention]);

// ---------------------------------------------------------------------------
// The query
// ---------------------------------------------------------------------------

export type TenderListState = {
  filter: TenderFilter;
  sort?: TenderSort;
  offset: number;
  first: number;
};

/**
 * The browser's UTC offset in whole hours, the unit the API takes for "today"
 * when it works out which tenders need attention (a half-hour zone rounds to
 * the nearest hour).
 */
export const browserTimezoneOffsetHours = (date: Date = new Date()): number => {
  const hours = Math.round(-date.getTimezoneOffset() / 60);
  return hours === 0 ? 0 : hours;
};

/**
 * The list state as the query's variables. Filter keys held present-but-empty
 * (a filter chip added with no value yet) and empty operator objects are
 * dropped so only live filters reach the server.
 */
export const tenderListVariables = (
  storeId: string,
  state: TenderListState,
  timezoneOffset: number
): TendersVariables => ({
  storeId,
  filter: stripEmpty(state.filter),
  sort: state.sort,
  page: { first: state.first, offset: state.offset },
  timezoneOffset,
});

/**
 * The export's variables: the list's filter and order, with no page, so every
 * matching tender comes back.
 */
export const tenderExportVariables = (
  storeId: string,
  state: Pick<TenderListState, 'filter' | 'sort'>,
  timezoneOffset: number
): TendersVariables => ({
  storeId,
  filter: stripEmpty(state.filter),
  sort: state.sort,
  timezoneOffset,
});

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/**
 * The export's columns in the list's default order, each header with how its
 * cell reads. It never consults which columns the user has shown, hidden or
 * moved: the file holds all of them so a user can arrange them in the
 * spreadsheet.
 */
const EXPORT_COLUMNS: readonly {
  header: () => string;
  cell: (row: TenderRowFragment) => string | number;
}[] = [
  { header: () => t('label.number'), cell: row => row.number },
  {
    header: () => t('label.status'),
    cell: row => tenderStatusLabel(row.status),
  },
  { header: () => t('label.description'), cell: row => row.description ?? '' },
  { header: () => t('label.method'), cell: methodText },
  {
    header: () => t('tender.overview.column-sourcing'),
    cell: row => sourcingTypeText(row),
  },
  {
    header: () => t('label.our-reference'),
    cell: row => row.reference ?? '',
  },
  {
    header: () => t('label.created'),
    cell: row => exportDate(row.createdDatetime),
  },
  {
    header: () => t('label.advertisement-date'),
    cell: row =>
      row.advertisedDatetime ? exportDate(row.advertisedDatetime) : '',
  },
  {
    header: () => t('label.response-deadline'),
    cell: row =>
      row.responseDeadlineDatetime
        ? exportDate(row.responseDeadlineDatetime)
        : '',
  },
  { header: () => t('label.term'), cell: termText },
];

export const tenderExportHeaders = (): string[] =>
  EXPORT_COLUMNS.map(column => column.header());

export const tenderExportRows = (
  rows: TenderRowFragment[]
): (string | number)[][] =>
  rows.map(row => EXPORT_COLUMNS.map(column => column.cell(row)));

// ---------------------------------------------------------------------------
// Bulk actions
// ---------------------------------------------------------------------------

/**
 * One selected tender, as the list hands it to the bulk actions: the id the
 * mutations need, its number to name it in a report, and whether it can be
 * deleted. Read off the row as it is selected, so a tender chosen on an
 * earlier page still carries what the actions need.
 */
export type TenderSelection = {
  id: string;
  number?: number;
  deletable: boolean;
};

/**
 * A tender can be deleted only while it is in Planning and has never been
 * confirmed (rules § deleting tenders); one returned to Planning has been
 * confirmed, so it can't.
 */
export const isTenderDeletable = (
  row: Pick<TenderRowFragment, 'status' | 'everConfirmed'>
): boolean => row.status === 'PLANNING' && !row.everConfirmed;

/** Delete is open only while every selected tender can be deleted. */
export const canDeleteSelection = (
  selection: readonly Pick<TenderSelection, 'deletable'>[]
): boolean => selection.length > 0 && selection.every(s => s.deletable);

/** One tender's result from a batch mutation. */
export type BatchEntry = {
  id: string;
  response: { __typename: string; error?: { description: string } };
};

export type BatchSummary = {
  /** Tenders the action went through for. */
  doneCount: number;
  /** Tenders the server refused, in selection order. */
  refused: { id: string; description?: string }[];
};

/**
 * Fold a batch's per-tender results. A refused tender never stops the others,
 * so the report has to state both halves.
 */
export const summariseBatch = (
  entries: readonly BatchEntry[],
  errorTypename: string
): BatchSummary => ({
  doneCount: entries.filter(e => e.response.__typename !== errorTypename)
    .length,
  refused: entries
    .filter(e => e.response.__typename === errorTypename)
    .map(e => ({ id: e.id, description: e.response.error?.description })),
});
