import {
  formatCurrency,
  localisedDate,
  localisedDateTime,
  t,
  type LocaleKey,
} from '@/intl';
import { countdown, daysUntil } from '../procurement/countdown';
import { deliveryMethodText as deliveryMethod } from '../procurement/deliveryMethod';
import { quotedAmount } from './quotedAmount';
import type { TenderFrameFragment } from '../procurement/tender.generated';
import type {
  TenderEvaluationLinesResult,
  TenderEvaluationLinesVariables,
  TenderEvaluationListLineFragment,
  TenderEvaluationPreferredQuoteFragment,
} from './evaluation.generated';

/*
 * The Evaluate tab's list of lines (spec/procurement/evaluation ui-surface
 * EV1, rules § the list of tender lines): which state the tab is in, each
 * row's words and colour, and the views with their counts. Plain functions,
 * so the rules are tested without a DOM. The server counts, filters and
 * searches; this module decides what is shown of it.
 */

export type TenderStatus = TenderFrameFragment['status'];
export type EvaluationLine = TenderEvaluationListLineFragment;
export type PreferredQuote = TenderEvaluationPreferredQuoteFragment;
export type EvaluationSummary = Extract<
  TenderEvaluationLinesResult['tenderEvaluationLines'],
  { __typename: 'TenderEvaluationLinesNode' }
>['summary'];
export type LinesFilter = NonNullable<TenderEvaluationLinesVariables['filter']>;
export type LineView = NonNullable<LinesFilter['view']>;

// ── The tab's state ─────────────────────────────────────────────────────────

/** Quotes exist only from Responses Received (rules § editing by status). */
const BEFORE_QUOTES: readonly TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
];

/** Advertised and before, the tab shows its empty state only. */
export const isBeforeQuotes = (status: TenderStatus): boolean =>
  BEFORE_QUOTES.includes(status);

/**
 * Whether the tab shows its filter bar (search, Show and Exchange rates):
 * not before quotes arrive, when the empty state alone is shown.
 */
export const showsFilterBar = (status: TenderStatus | undefined): boolean =>
  !!status && !isBeforeQuotes(status);

const deadlinePassed = (deadline: string, now: Date): boolean =>
  new Date(deadline).getTime() <= now.getTime();

/**
 * When quotes close, plainly, then how far off that is in calendar days. A
 * deadline at midnight reads as the end of the day before: "03/12/2026,
 * 00:00" was read as the end of the 3rd.
 */
export const closingText = (deadline: string, now: Date): string => {
  const due = new Date(deadline);
  const midnight = due.getHours() === 0 && due.getMinutes() === 0;
  const day = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  if (midnight) day.setDate(day.getDate() - 1);
  const when = countdown(daysUntil(day, now));
  return midnight
    ? t('tender.evaluation.closing-midnight', {
        date: localisedDate(day),
        countdown: when,
      })
    : t('tender.evaluation.closing-datetime', {
        datetime: localisedDateTime(deadline),
        countdown: when,
      });
};

/** "Quotes close at midnight at the end of 02/12/2026 (today). You can
 *  evaluate them after that." */
export const quotesCloseText = (deadline: string, now: Date): string =>
  t('tender.evaluation.quotes-close-at', { when: closingText(deadline, now) });

/**
 * The empty state's line before quotes arrive: when quotes close, or were
 * due once the deadline has passed. Empty with no deadline set.
 */
export const quotesDueText = (deadline: string | null, now: Date): string => {
  if (!deadline) return '';
  return deadlinePassed(deadline, now)
    ? t('tender.evaluation.quotes-were-due-by', {
        datetime: localisedDateTime(deadline),
      })
    : quotesCloseText(deadline, now);
};

/**
 * The tab's notice: at Responses Received, until the response deadline, the
 * quotes can't be evaluated yet. Undefined when there is no notice.
 */
export const quotesCloseNotice = (
  status: TenderStatus,
  deadline: string | null,
  now: Date
): string | undefined =>
  status === 'RESPONSES_RECEIVED' && deadline && !deadlinePassed(deadline, now)
    ? quotesCloseText(deadline, now)
    : undefined;

/**
 * Statuses at which a tender's rates can change (rules § editing by status).
 */
const RATES_EDITABLE: readonly TenderStatus[] = [
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

/**
 * The Exchange rates window opens read only at Finalised and without the
 * "create and edit tenders" ability (ui-surface EV3).
 */
export const ratesReadOnly = (
  status: TenderStatus,
  canMutate: boolean
): boolean => !canMutate || !RATES_EDITABLE.includes(status);

/** Amounts in the store's currency, the mark and the cheapest view wait for
 *  confirmed rates (rules § exchange rates). */
export const ratesConfirmed = (
  confirmedDatetime: string | null | undefined
): boolean => !!confirmedDatetime;

// ── Each row ────────────────────────────────────────────────────────────────

/** The lines in line-number order. The server sends them so; the same array
 *  comes back when it did, so a refresh doesn't rebuild the rows. */
export const inLineNumberOrder = (lines: EvaluationLine[]): EvaluationLine[] =>
  lines.every(
    (line, i) => i === 0 || lines[i - 1]!.lineNumber <= line.lineNumber
  )
    ? lines
    : [...lines].sort((a, b) => a.lineNumber - b.lineNumber);

/** The item's name as the line holds it, else the item's own. */
export const lineItemName = (line: EvaluationLine): string =>
  line.itemName ?? line.item.name;

/** Quotes: blank for a line with none. */
export const quotesText = (line: EvaluationLine): string =>
  line.quoteCount > 0 ? String(line.quoteCount) : '';

/**
 * Where a line is, as its Preferred bid column says it (rules § the list of
 * tender lines): no quotes; a preferred quote; every quote disqualified, so
 * none is acceptable; or, with none preferred, every quote marked (choose a
 * preferred one), some marked, or none.
 */
export type LineState =
  | { kind: 'NO_QUOTES' }
  | { kind: 'PREFERRED'; quote: PreferredQuote }
  | { kind: 'NONE_ACCEPTABLE' }
  | { kind: 'TO_CHOOSE' }
  | { kind: 'PARTLY_MARKED'; marked: number; total: number }
  | { kind: 'NOT_EVALUATED' };

export const lineState = (line: EvaluationLine): LineState => {
  if (line.quoteCount === 0) return { kind: 'NO_QUOTES' };
  if (line.preferredQuoteState === 'PREFERRED' && line.preferredQuote)
    return { kind: 'PREFERRED', quote: line.preferredQuote };
  if (line.disqualifiedCount >= line.quoteCount)
    return { kind: 'NONE_ACCEPTABLE' };
  if (line.evaluatedCount === 0) return { kind: 'NOT_EVALUATED' };
  if (line.evaluatedCount < line.quoteCount)
    return {
      kind: 'PARTLY_MARKED',
      marked: line.evaluatedCount,
      total: line.quoteCount,
    };
  return { kind: 'TO_CHOOSE' };
};

/** The evaluators are done with a line: it has a preferred quote, or every
 *  quote is disqualified. */
export const isReviewed = (line: EvaluationLine): boolean => {
  const kind = lineState(line).kind;
  return kind === 'PREFERRED' || kind === 'NONE_ACCEPTABLE';
};

/** A Preferred bid cell's words: muted while there is something left to do,
 *  with a tick once the line is reviewed. "No quotes received" is plain: the
 *  row's warning tint already marks it, and red words on that tint read
 *  below AA contrast. */
export type PreferredCell = {
  text: string;
  tone: 'plain' | 'muted';
  tick: boolean;
};

/** Preferred bid: the supplier, or the line's state in words. */
export const preferredQuoteCell = (line: EvaluationLine): PreferredCell => {
  const state = lineState(line);
  switch (state.kind) {
    case 'NO_QUOTES':
      return {
        text: t('tender.evaluation.no-quotes-received'),
        tone: 'plain',
        tick: false,
      };
    case 'PREFERRED':
      return { text: state.quote.supplierName, tone: 'plain', tick: true };
    case 'NONE_ACCEPTABLE':
      return {
        text: t('tender.evaluation.no-acceptable-quote'),
        tone: 'plain',
        tick: true,
      };
    case 'TO_CHOOSE':
      return {
        text: t('tender.evaluation.choose-preferred-quote'),
        tone: 'muted',
        tick: false,
      };
    case 'PARTLY_MARKED':
      return {
        text: t('tender.evaluation.n-of-total-marked', {
          count: state.marked,
          total: state.total,
        }),
        tone: 'muted',
        tick: false,
      };
    case 'NOT_EVALUATED':
      return {
        text: t('tender.quote.not-evaluated'),
        tone: 'muted',
        tick: false,
      };
  }
};

/** The preferred quote, while the line has one. */
export const preferredQuote = (line: EvaluationLine): PreferredQuote | null =>
  line.preferredQuoteState === 'PREFERRED' ? line.preferredQuote : null;

/** The preferred quote's manufacturer, packs, pack size and units: from the
 *  line's preferred quote, and blank on a line with none. */
export const manufacturerText = (line: EvaluationLine) =>
  preferredQuote(line)?.manufacturerName;
export const offeredPacks = (line: EvaluationLine) =>
  preferredQuote(line)?.offeredNumberOfPacks;
export const offeredPackSize = (line: EvaluationLine) =>
  preferredQuote(line)?.offeredPackSize;
export const offeredQuantity = (line: EvaluationLine) =>
  preferredQuote(line)?.offeredQuantity;

/** The preferred quote's currency and shelf life, for the columns that can
 *  be added. */
export const quotedCurrency = (line: EvaluationLine) =>
  preferredQuote(line)?.currencyCode;
export const shelfLifeText = (line: EvaluationLine) =>
  preferredQuote(line)?.shelfLife;

/** "Not the cheapest" beside the preferred supplier, once the rates are
 *  confirmed. */
export const showsNotCheapest = (
  line: EvaluationLine,
  confirmed: boolean
): boolean =>
  confirmed && preferredQuote(line) !== null && line.preferredIsNotCheapest;

/** The preferred quote's columns (Manufacturer, Offered packs, Offered pack
 *  size, Offered units and Total) show once any line has a preferred quote:
 *  until then they would be empty columns taking the table's width. */
export const showsPreferredDetails = (summary: EvaluationSummary | undefined) =>
  (summary?.linesWithPreferredQuote ?? 0) > 0;

/** "Total (USD)" once the rates are confirmed, else "Total". */
export const totalHeader = (confirmed: boolean, homeCurrency: string) =>
  confirmed
    ? t('tender.evaluation.total-in-currency', { currency: homeCurrency })
    : t('label.total');

/**
 * The preferred quote's total: in the store's currency once the rates are
 * confirmed, in the currency quoted before then (and for a quote whose
 * currency the tender has no rate for).
 */
export const lineTotal = (
  line: EvaluationLine,
  confirmed: boolean,
  homeCurrency: string
): string => {
  const quote = preferredQuote(line);
  if (!quote) return '';
  if (confirmed && quote.totalInStoreCurrency !== null)
    return formatCurrency(quote.totalInStoreCurrency, homeCurrency);
  return quotedAmount(quote.totalInQuoteCurrency, quote.currencyCode);
};

/** The preferred quote's price per pack, as quoted. */
export const pricePerPackText = (line: EvaluationLine): string => {
  const quote = preferredQuote(line);
  return quote ? quotedAmount(quote.pricePerPack, quote.currencyCode, 6) : '';
};

/** The preferred quote's total, as quoted. */
export const totalQuotedText = (line: EvaluationLine): string => {
  const quote = preferredQuote(line);
  return quote
    ? quotedAmount(quote.totalInQuoteCurrency, quote.currencyCode)
    : '';
};

/** The preferred quote's delivery time, as the supplier gave it. */
export const deliveryTimeText = (line: EvaluationLine): string =>
  preferredQuote(line)?.deliveryTime ?? '';

/** The preferred quote's delivery method: Sea, Air or Road in the user's
 *  language, or as the supplier gave it. */
export const deliveryMethodText = (line: EvaluationLine): string => {
  const quote = preferredQuote(line);
  return quote ? deliveryMethod(quote.deliveryMethod) : '';
};

/** Row marks: no quotes a warning, a reviewed line a success. */
export const lineTint = (
  line: EvaluationLine
): 'warning' | 'success' | undefined => {
  if (line.quoteCount === 0) return 'warning';
  return isReviewed(line) ? 'success' : undefined;
};

/** A row with quotes opens its line page; one with none can't be opened. */
export const canOpenLine = (line: EvaluationLine): boolean =>
  line.quoteCount > 0;

// ── Columns ─────────────────────────────────────────────────────────────────

/** The columns a user can add from the column settings, hidden until then
 *  (e2e/TESTIDS.md › Procurement › Evaluate). The table builds each of these
 *  columns' id from here, so the hidden list can't drift from the table. */
export const EXTRA_COLUMN = {
  suppliersQuoting: 'suppliersQuoting',
  disqualified: 'disqualified',
  requestedNumberOfPacks: 'requestedNumberOfPacks',
  requestedPackSize: 'requestedPackSize',
  requestedTotal: 'requestedTotal',
  productSpecifications: 'productSpecifications',
  supplyConditions: 'supplyConditions',
  internalComment: 'internalComment',
  pricePerPack: 'pricePerPack',
  currency: 'currency',
  totalQuoted: 'totalQuoted',
  deliveryTime: 'deliveryTime',
  deliveryMethod: 'deliveryMethod',
  shelfLife: 'shelfLife',
} as const;

export const EXTRA_COLUMN_IDS = Object.values(EXTRA_COLUMN);

export type ExtraColumnId = (typeof EXTRA_COLUMN)[keyof typeof EXTRA_COLUMN];

/** The table's default column visibility: every extra column hidden. */
export const defaultColumnVisibility = (): Record<ExtraColumnId, false> =>
  Object.fromEntries(EXTRA_COLUMN_IDS.map(id => [id, false])) as Record<
    ExtraColumnId,
    false
  >;

// ── Views and search ────────────────────────────────────────────────────────

/** The list's filters, as the filter bar holds them: Code or name
 *  (`filter-input-search`) and Show (`filter-input-show`), each added from
 *  Add filter, as the prototype has them. Present as null when its chip is on
 *  the bar with nothing chosen. */
export type ListFilter = { show?: LineView | null; search?: string | null };

/** The tab opens on every line, with no filter on the bar. */
export const DEFAULT_FILTER: ListFilter = {};

type OfferedView = Exclude<LineView, 'ALL_LINES'>;

const VIEW_LABEL: Record<OfferedView, LocaleKey> = {
  LINES_WITH_NO_QUOTES: 'tender.evaluation.view-no-quotes',
  NOT_REVIEWED: 'tender.evaluation.view-not-reviewed',
  NO_PREFERRED_QUOTE_YET: 'tender.evaluation.view-no-preferred',
  CHEAPEST_QUOTE_NOT_PREFERRED: 'tender.evaluation.view-not-cheapest',
  QUOTES_STILL_TO_EVALUATE: 'tender.evaluation.view-to-evaluate',
};

/** Each view's name with no count, for while the counts aren't read yet. */
const VIEW_NAME: Record<OfferedView, LocaleKey> = {
  LINES_WITH_NO_QUOTES: 'tender.evaluation.view-name-no-quotes',
  NOT_REVIEWED: 'tender.evaluation.view-name-not-reviewed',
  NO_PREFERRED_QUOTE_YET: 'tender.evaluation.view-name-no-preferred',
  CHEAPEST_QUOTE_NOT_PREFERRED: 'tender.evaluation.view-name-not-cheapest',
  QUOTES_STILL_TO_EVALUATE: 'tender.evaluation.view-name-to-evaluate',
};

/** The views Show offers, in order. A direct-contracting tender has no
 *  preferred quotes, so it offers the lines with quotes still to evaluate in
 *  place of the views about them (rules § direct contracting). */
const COMPETITIVE_VIEWS: readonly OfferedView[] = [
  'LINES_WITH_NO_QUOTES',
  'NOT_REVIEWED',
  'NO_PREFERRED_QUOTE_YET',
  'CHEAPEST_QUOTE_NOT_PREFERRED',
];
const DIRECT_CONTRACTING_VIEWS: readonly OfferedView[] = [
  'LINES_WITH_NO_QUOTES',
  'QUOTES_STILL_TO_EVALUATE',
];

/** How many lines a view lists, over the whole tender whatever the filters:
 *  the server counts each, with the rule the view lists by, so a count can't
 *  disagree with its view. */
const viewCount = (view: OfferedView, summary: EvaluationSummary): number => {
  switch (view) {
    case 'LINES_WITH_NO_QUOTES':
      return summary.linesWithNoQuotes;
    case 'NOT_REVIEWED':
      return summary.linesNotReviewed;
    case 'NO_PREFERRED_QUOTE_YET':
      return summary.linesNoPreferredQuoteYet;
    case 'CHEAPEST_QUOTE_NOT_PREFERRED':
      return summary.linesCheapestNotPreferred;
    case 'QUOTES_STILL_TO_EVALUATE':
      return summary.linesQuotesStillToEvaluate;
  }
};

/** Whether Show offers a view: Not the cheapest only once the rates are
 *  confirmed, and the direct-contracting views on such a tender. */
const offersView = (
  view: LineView,
  confirmed: boolean,
  directContracting: boolean
): view is OfferedView =>
  (directContracting ? DIRECT_CONTRACTING_VIEWS : COMPETITIVE_VIEWS).includes(
    view as OfferedView
  ) &&
  (confirmed || view !== 'CHEAPEST_QUOTE_NOT_PREFERRED');

/** The views Show offers, each with how many lines it lists. All items is
 *  the empty choice. Until the summary is read, a view names no count: "(0)"
 *  would say there are none. */
export const viewOptions = (
  confirmed: boolean,
  directContracting: boolean,
  summary: EvaluationSummary | undefined
): { value: OfferedView | ''; label: string }[] => [
  { value: '', label: t('label.all-items') },
  ...(directContracting ? DIRECT_CONTRACTING_VIEWS : COMPETITIVE_VIEWS)
    .filter(view => offersView(view, confirmed, directContracting))
    .map(view => ({
      value: view,
      label: summary
        ? t(VIEW_LABEL[view], { count: viewCount(view, summary) })
        : t(VIEW_NAME[view]),
    })),
];

/** The view the list is read with: one Show doesn't offer reads as every
 *  line. */
export const effectiveView = (
  filter: ListFilter,
  confirmed: boolean,
  directContracting = false
): LineView | undefined => {
  const view = filter.show ?? undefined;
  if (!view || view === 'ALL_LINES') return undefined;
  return offersView(view, confirmed, directContracting) ? view : undefined;
};

/** The filter the list is read with: the view, and the search by item code
 *  or name. */
export const linesFilter = (
  filter: ListFilter,
  confirmed: boolean,
  directContracting = false
): LinesFilter => {
  const view = effectiveView(filter, confirmed, directContracting);
  const itemCodeOrName = (filter.search ?? '').trim();
  return {
    ...(view ? { view } : {}),
    ...(itemCodeOrName ? { itemCodeOrName } : {}),
  };
};

/** The table's empty state, once quotes have arrived. */
export const emptyListText = (canSeeQuotes: boolean): string =>
  canSeeQuotes
    ? t('tender.evaluation.no-lines-match')
    : t('error.no-permission');
