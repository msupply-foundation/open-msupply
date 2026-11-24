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

/** The route the tender can still be changed to, or none once it is sent. */
export type ChosenRoute = NonNullable<AdvertisingRoute>;

/**
 * Whether the route can still change: until the tender is sent, that is, in
 * Planning, or Confirmed and not yet uploaded to HSH (sourcing rules
 * § advertising route).
 */
export const routeCanChange = (
  status: TenderStatus,
  uploadedToHsh: boolean
): boolean =>
  (status === 'PLANNING' || status === 'CONFIRMED') && !uploadedToHsh;

/**
 * With no route chosen yet, the Source tab asks how the tender is sent, with
 * a card for each route. Only while planning: confirming needs a route.
 */
export const showsRouteChoice = (
  status: TenderStatus,
  route: AdvertisingRoute | undefined
): boolean => status === 'PLANNING' && !route;

/**
 * The route line, "Sending through Health Supply Hub · Change" or "Sending it
 * yourself · Change", once a route is chosen and until the tender is sent:
 *
 * - `change`: Change opens the route window.
 * - `approver-only`: on HSH, a user without the confirm-tenders ability reads
 *   "Only a procurement approver can change this": only an approver takes a
 *   tender off HSH.
 * - `none`: no Change, for a user who can't edit the tender, or sending it
 *   yourself on a server not connected to HSH, where there is nothing else
 *   to choose.
 */
export type RouteLine = {
  route: ChosenRoute;
  change: 'change' | 'approver-only' | 'none';
};

export const routeLine = (
  status: TenderStatus,
  route: AdvertisingRoute | undefined,
  uploadedToHsh: boolean,
  hshConnected: boolean,
  abilities: { mutate: boolean; confirm: boolean }
): RouteLine | undefined => {
  if (!route || !routeCanChange(status, uploadedToHsh)) return undefined;
  const change = !abilities.mutate
    ? 'none'
    : route === 'HSH'
      ? abilities.confirm
        ? 'change'
        : 'approver-only'
      : hshConnected
        ? 'change'
        : 'none';
  return { route, change };
};

/**
 * In the route window, the notes under the choice: an officer moving a tender
 * onto HSH is told only an approver can take it off again, and moving onto
 * HSH says how many suppliers invited here are removed.
 */
export const routeWindowNotes = (input: {
  current: AdvertisingRoute | undefined;
  chosen: ChosenRoute;
  isApprover: boolean;
  invitedCount: number;
}): { approverOnly: boolean; removed: number } => {
  const ontoHsh = input.chosen === 'HSH' && input.current !== 'HSH';
  return {
    approverOnly: ontoHsh && !input.isApprover,
    removed: ontoHsh ? input.invitedCount : 0,
  };
};

/**
 * The band at the top of the tab, by status, once the route line is
 * accounted for:
 *
 * - `confirmed`: sending it yourself at Confirmed: the confirmed line, with
 *   Return to Planning at its end.
 * - `hsh-confirmed`: on HSH at Confirmed: Return to Planning, until it is
 *   uploaded.
 * - `sent`: sent yourself: the Sent to suppliers chip and its dates.
 * - `hsh-uploaded`: uploaded to HSH: Open on Health Supply Hub, with a chip
 *   when HSH couldn't be read or holds it withdrawn or cancelled.
 * - `none`: Planning, which has the route line only, and Finalised, which
 *   shows the core's finalised notice only.
 */
export type RouteRow =
  | { kind: 'confirmed' }
  | { kind: 'sent' }
  | { kind: 'hsh-confirmed' }
  | { kind: 'hsh-uploaded' }
  | { kind: 'none' };

export const routeRow = (
  status: TenderStatus,
  route: AdvertisingRoute | undefined,
  uploadedToHsh = false
): RouteRow => {
  if (status === 'PLANNING' || status === 'FINALISED') return { kind: 'none' };
  if (route === 'HSH' && uploadedToHsh) return { kind: 'hsh-uploaded' };
  if (status === 'CONFIRMED')
    return { kind: route === 'HSH' ? 'hsh-confirmed' : 'confirmed' };
  return { kind: 'sent' };
};

/** The route the line's window, or a route card, asks for. */
export const routeInput = (
  tenderId: string,
  route: ChosenRoute
): UpdateTenderAdvertisingRouteVariables['input'] => ({
  tenderId,
  advertisingRoute: route,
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
 * Removing suppliers stays open until Finalised, and needs the create-and-edit
 * ability; without either the list is read only. Once the tender is uploaded
 * to HSH it stops: HSH can't withdraw an invitation (hsh rules § what HSH
 * locks). Inviting is `addSuppliersAction`'s.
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
 * disabled once its one supplier is invited. Only when sending it yourself:
 * on the HSH route suppliers are invited on HSH, and before a route is chosen
 * the tab asks for one.
 */
export const addSuppliersAction = (
  status: TenderStatus,
  sourcingType: SourcingType,
  invitedCount: number,
  canMutate: boolean,
  route: AdvertisingRoute | undefined
): ToolbarAction => {
  const direct = sourcingType === 'DIRECT_CONTRACTING';
  return {
    shown: route === 'OTHER' && canChangeSuppliers(status, canMutate),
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
