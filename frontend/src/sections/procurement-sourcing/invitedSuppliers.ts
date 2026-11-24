import { t, tPlural } from '@/intl';
import { generateUUID } from '@/uuid';
import type { TenderFrameFragment } from '../procurement/tender.generated';
import type { NextAction } from '../procurement/frame/TenderPageContext';
import { TENDER_STATUSES } from '../procurement/frame/tenderStatus';
import type {
  DeleteTenderSuppliersResult,
  InsertTenderSuppliersVariables,
  TenderSupplierRowFragment,
  UpdateTenderAdvertisingRouteVariables,
} from './tenderSuppliers.generated';

// The Source tab's rules as pure functions (spec/procurement/sourcing
// ui-surface SR1 and rules § editing by status): what the route row shows at
// each status, what the invited suppliers list shows and allows, and how an
// action becomes its mutation's input.

export type TenderStatus = TenderFrameFragment['status'];
export type AdvertisingRoute = TenderFrameFragment['advertisingRoute'];
export type SourcingType = TenderFrameFragment['sourcingType'];
export type InvitedSupplier = TenderSupplierRowFragment;

const atOrAfter = (status: TenderStatus, from: TenderStatus): boolean =>
  TENDER_STATUSES.indexOf(status) >= TENDER_STATUSES.indexOf(from);

// ── How the tender reaches suppliers ────────────────────────────────────────

/**
 * The route row at the top of the tab:
 *
 * - `planning`: the Use Health Supply Hub switch, shown only when the server is
 *   connected to HSH (`switchShown`), and the Other text under it while the
 *   route is Other, or alone where there is no switch. With the switch on,
 *   the HSH text is under it instead (hsh ui-surface H2). The switch can be
 *   changed only with the create-and-edit ability.
 * - `confirmed`: the confirmed line, with Return to Planning at its end.
 * - `sent`: the Sent to suppliers chip and its dates.
 * - `hsh-confirmed`: a confirmed tender on the HSH route, not yet uploaded:
 *   its confirmed line, with Upload to Health Supply Hub and Return to
 *   Planning at its end (hsh ui-surface H2).
 * - `hsh-uploaded`: a tender uploaded to HSH: where it has got to there, from
 *   the check made on opening the tab, and Open in Health Supply Hub.
 * - `none`: Finalised shows the core's finalised notice only.
 */
export type RouteRow =
  | {
      kind: 'planning';
      switchShown: boolean;
      switchOn: boolean;
      switchEditable: boolean;
      showsOtherText: boolean;
      showsHshText: boolean;
    }
  | { kind: 'confirmed' }
  | { kind: 'sent' }
  | { kind: 'hsh-confirmed' }
  | { kind: 'hsh-uploaded' }
  | { kind: 'none' };

export const routeRow = (
  status: TenderStatus,
  route: AdvertisingRoute,
  hshConnected: boolean,
  canMutate: boolean,
  uploadedToHsh = false
): RouteRow => {
  if (status === 'PLANNING')
    return {
      kind: 'planning',
      switchShown: hshConnected,
      switchOn: route === 'HSH',
      switchEditable: hshConnected && canMutate,
      showsOtherText: route === 'OTHER' || !hshConnected,
      showsHshText: hshConnected && route === 'HSH',
    };
  if (status === 'FINALISED') return { kind: 'none' };
  if (route === 'HSH' && uploadedToHsh) return { kind: 'hsh-uploaded' };
  if (status === 'CONFIRMED')
    return { kind: route === 'HSH' ? 'hsh-confirmed' : 'confirmed' };
  return { kind: 'sent' };
};

/** The route the switch asks for. */
export const routeInput = (
  tenderId: string,
  on: boolean
): UpdateTenderAdvertisingRouteVariables['input'] => ({
  tenderId,
  advertisingRoute: on ? 'HSH' : 'OTHER',
});

export const confirmedLine = (username: string, datetime: string): string =>
  t('tender.sourcing.confirmed-line', { user: username, datetime });

/**
 * "Sent _date_ · Quotes due _date and time_", or "Quotes closed …" once the
 * response deadline has passed.
 */
export const sentLine = (
  sent: string,
  deadline: string,
  deadlinePassed: boolean
): string =>
  t(
    deadlinePassed
      ? 'tender.sourcing.sent-quotes-closed'
      : 'tender.sourcing.sent-quotes-due',
    { date: sent, datetime: deadline }
  );

export const deadlinePassed = (
  deadline: string | null | undefined,
  now: Date
): boolean => !!deadline && new Date(deadline).getTime() < now.getTime();

// ── Invited suppliers ───────────────────────────────────────────────────────

/** The count columns show from Responses Received, to every user. */
export const showsCounts = (status: TenderStatus): boolean =>
  atOrAfter(status, 'RESPONSES_RECEIVED');

/**
 * Inviting and removing suppliers stay open until Finalised, and need the
 * create-and-edit ability; without either the list is read only. Once the
 * tender is uploaded to HSH they stop: HSH can't withdraw an invitation, and
 * more suppliers are invited on HSH (hsh rules § what HSH locks).
 */
export const canChangeSuppliers = (
  status: TenderStatus,
  canMutate: boolean,
  uploadedToHsh = false
): boolean => canMutate && status !== 'FINALISED' && !uploadedToHsh;

/** The list's columns, in order; their ids are the e2e column ids. */
export const SUPPLIER_COLUMNS = [
  'name',
  'code',
  'dateSent',
  'dateResponded',
  'supplierReference',
  'validUntilDate',
  'linesBid',
  'quoteCount',
  'preferredCount',
  'acceptableCount',
  'disqualifiedCount',
] as const;
export type SupplierColumn = (typeof SUPPLIER_COLUMNS)[number];

export const COUNT_COLUMNS: readonly SupplierColumn[] = [
  'linesBid',
  'quoteCount',
  'preferredCount',
  'acceptableCount',
  'disqualifiedCount',
];

/** The columns shown at a status: the counts only from Responses Received. */
export const visibleColumns = (status: TenderStatus): SupplierColumn[] =>
  SUPPLIER_COLUMNS.filter(
    column => showsCounts(status) || !COUNT_COLUMNS.includes(column)
  );

/** A column's value on a row, for sorting. */
export const columnValue = (
  row: InvitedSupplier,
  column: SupplierColumn
): string | number => {
  switch (column) {
    case 'name':
      return row.supplier.name;
    case 'code':
      return row.supplier.code;
    case 'dateSent':
      return row.dateSent ?? '';
    case 'dateResponded':
      return row.dateResponded ?? '';
    case 'supplierReference':
      return row.supplierReference ?? '';
    case 'validUntilDate':
      return row.validUntilDate ?? '';
    case 'linesBid':
      return row.counts.linesBid;
    case 'quoteCount':
      return row.counts.quotes;
    case 'preferredCount':
      return row.counts.preferred;
    case 'acceptableCount':
      return row.counts.acceptable;
    case 'disqualifiedCount':
      return row.counts.disqualified;
  }
};

export type SupplierSort = { key: SupplierColumn; desc: boolean };

/** By supplier name, A to Z. */
export const DEFAULT_SORT: SupplierSort = { key: 'name', desc: false };

/**
 * The rows the list shows: those whose supplier name or code holds the search
 * text (any case), in the chosen order. Ties keep name order. The list is
 * read whole, so search and sort run on what is loaded.
 */
export const shownSuppliers = (
  rows: readonly InvitedSupplier[],
  search: string,
  sort: SupplierSort
): InvitedSupplier[] => {
  const needle = search.trim().toLocaleLowerCase();
  const matched = needle
    ? rows.filter(
        row =>
          row.supplier.name.toLocaleLowerCase().includes(needle) ||
          row.supplier.code.toLocaleLowerCase().includes(needle)
      )
    : [...rows];
  const compare = (a: string | number, b: string | number): number =>
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : String(a).localeCompare(String(b), undefined, { sensitivity: 'base' });
  return matched.sort((a, b) => {
    const order = compare(columnValue(a, sort.key), columnValue(b, sort.key));
    const byName = compare(a.supplier.name, b.supplier.name);
    return (sort.desc ? -order : order) || byName;
  });
};

/**
 * Remove is disabled, with its reason, while any selected supplier can't be
 * removed: one added from HSH, or one with quotes. The server says which.
 */
export const removeBlocked = (
  rows: readonly InvitedSupplier[],
  selectedIds: readonly string[]
): boolean =>
  selectedIds.some(id => {
    const row = rows.find(r => r.id === id);
    return !row || !row.canBeRemoved;
  });

export const removeQuestion = (count: number): string =>
  tPlural('tender.sourcing.remove-confirm', count);

/** The selected ids still listed, after the list is read again. */
export const keptSelection = (
  rows: readonly InvitedSupplier[],
  selectedIds: readonly string[]
): string[] => selectedIds.filter(id => rows.some(row => row.id === id));

/**
 * The supplier whose window is open: the row opened, read from the current
 * list, so the window follows a re-read and closes once the supplier is gone.
 */
export const openedSupplier = (
  rows: readonly InvitedSupplier[],
  openedId: string | undefined
): InvitedSupplier | undefined =>
  openedId === undefined ? undefined : rows.find(row => row.id === openedId);

/** The suppliers a remove refused, by name, and the first reason given. */
export const removeRefusals = (
  results: DeleteTenderSuppliersResult['deleteTenderSuppliers'],
  rows: readonly InvitedSupplier[]
): { names: string[]; reason?: string } => {
  const refused = results.filter(
    result => result.response.__typename === 'DeleteTenderSupplierError'
  );
  const first = refused[0]?.response;
  return {
    names: refused.map(
      result =>
        rows.find(row => row.id === result.id)?.supplier.name ?? result.id
    ),
    reason:
      first?.__typename === 'DeleteTenderSupplierError'
        ? first.error.description
        : undefined,
  };
};

/** The refused names and first reason, as the error line on the tab. */
export const removeRefusalMessage = (refused: {
  names: string[];
  reason?: string;
}): string =>
  t('tender.sourcing.remove-refused', {
    names: refused.names.join(', '),
    reason: refused.reason ?? '',
  });

// ── Toolbar actions ─────────────────────────────────────────────────────────

export type ToolbarAction = {
  shown: boolean;
  label: string;
  /** Why it is disabled; undefined while it is enabled. */
  disabledReason?: string;
};

/**
 * Add suppliers, or Add supplier on a direct-contracting tender, where it is
 * disabled once its one supplier is invited. Not shown once the tender is
 * uploaded to HSH.
 */
export const addSuppliersAction = (
  status: TenderStatus,
  sourcingType: SourcingType,
  invitedCount: number,
  canMutate: boolean,
  uploadedToHsh = false
): ToolbarAction => {
  const direct = sourcingType === 'DIRECT_CONTRACTING';
  return {
    shown: canChangeSuppliers(status, canMutate, uploadedToHsh),
    label: t(
      direct ? 'tender.sourcing.add-supplier' : 'tender.sourcing.add-suppliers'
    ),
    disabledReason:
      direct && invitedCount >= 1
        ? t('tender.sourcing.add-supplier-direct-reason')
        : undefined,
  };
};

/**
 * Quote template, at every status. Disabled while the tender has no tender
 * lines, or no invited supplier. `lineCount` is undefined while it isn't known.
 */
export const quoteTemplateAction = (
  lineCount: number | undefined,
  invitedCount: number
): ToolbarAction => ({
  shown: true,
  label: t('tender.sourcing.quote-template'),
  disabledReason:
    lineCount === 0
      ? t('tender.sourcing.quote-template-no-lines')
      : invitedCount === 0
        ? t('tender.sourcing.quote-template-no-suppliers')
        : undefined,
});

/**
 * With no supplier invited, the list shows its empty state (with Add
 * suppliers where inviting is open). Not while the first read is pending.
 */
export const showsEmptyState = (
  loaded: boolean,
  invitedCount: number
): boolean => loaded && invitedCount === 0;

/** Next: Evaluate ends the tab from Responses Received. */
export const showsNextEvaluate = (status: TenderStatus): boolean =>
  showsCounts(status);

/**
 * Next: Evaluate as the page footer's main action while the Source tab is
 * open: from Responses Received on, Finalised included, and not while
 * invited-supplier rows are selected (the bulk-action bar takes the footer's
 * place). It opens the Evaluate tab.
 */
export const nextEvaluateAction = (
  status: TenderStatus | undefined,
  selecting: boolean,
  open: () => void
): NextAction | undefined =>
  status && showsNextEvaluate(status) && !selecting
    ? {
        label: t('tender.sourcing.next-evaluate'),
        testId: 'tender-source-next-evaluate',
        onPress: open,
      }
    : undefined;

/**
 * The tender's line count from the Source tab's read; undefined while it
 * isn't known.
 */
export const lineCountFrom = (
  tenderLines: { __typename: string; totalCount?: number } | undefined
): number | undefined =>
  tenderLines?.__typename === 'TenderLineConnector'
    ? tenderLines.totalCount
    : undefined;

// ── Inviting ────────────────────────────────────────────────────────────────

/**
 * The invite request: each ticked supplier with a new id, and the browser's
 * offset from UTC in hours, so a supplier invited after the tender is
 * Advertised gets the user's today as its date sent.
 */
export const insertVariables = (
  storeId: string,
  tenderId: string,
  nameIds: readonly string[],
  timezoneOffset: number,
  newId: () => string = generateUUID
): InsertTenderSuppliersVariables => ({
  storeId,
  input: {
    tenderId,
    suppliers: nameIds.map(nameId => ({ id: newId(), nameId })),
  },
  timezoneOffset,
});
