import {
  formatCurrency,
  localisedDateTime,
  t,
  tPlural,
  type LocaleKey,
} from '@/intl';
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
 * EV1, rules § the list of tender lines): which state the tab is in, the
 * summary, each row's words and the views. Plain functions, so the rules are
 * tested without a DOM. The server counts, filters and searches; this module
 * decides what is shown of it.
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
 * The empty state's line before quotes arrive: when quotes are due, or were
 * due once the deadline has passed. Empty with no deadline set.
 */
export const quotesDueText = (deadline: string | null, now: Date): string => {
  if (!deadline) return '';
  const datetime = localisedDateTime(deadline);
  return deadlinePassed(deadline, now)
    ? t('tender.evaluation.quotes-were-due-by', { datetime })
    : t('tender.evaluation.quotes-due-by', { datetime });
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
    ? t('tender.evaluation.quotes-close-notice', {
        datetime: localisedDateTime(deadline),
      })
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

// ── The summary ─────────────────────────────────────────────────────────────

/** "n lines · n with no quotes · n of m evaluated · n with a preferred quote" */
export const summaryText = (
  summary: EvaluationSummary,
  acceptableLines?: number
): string =>
  [
    tPlural('tender.evaluation.summary-lines', summary.lineCount),
    t('tender.evaluation.summary-no-quotes', {
      count: summary.linesWithNoQuotes,
    }),
    t('tender.evaluation.summary-evaluated', {
      count: summary.evaluatedLines,
      total: summary.linesWithQuotes,
    }),
    // A direct-contracting tender has no preferred quotes: its last part
    // counts the lines with an acceptable quote (rules § direct contracting).
    acceptableLines === undefined
      ? t('tender.evaluation.summary-preferred', {
          count: summary.linesWithPreferredQuote,
        })
      : t('tender.evaluation.summary-acceptable', { count: acceptableLines }),
  ].join(' · ');

// ── Each row ────────────────────────────────────────────────────────────────

/** A cell's words, and whether they are muted. */
export type CellText = { text: string; muted: boolean };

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

/** Evaluated: "n of m", muted while some are left, or "All"; blank with no
 *  quotes. */
export const evaluatedText = (line: EvaluationLine): CellText | undefined => {
  if (line.quoteCount === 0) return undefined;
  return line.evaluatedCount >= line.quoteCount
    ? { text: t('label.all'), muted: false }
    : {
        text: t('tender.n-of-total', {
          count: line.evaluatedCount,
          total: line.quoteCount,
        }),
        muted: true,
      };
};

const PREFERRED_STATE_TEXT: Record<
  Exclude<EvaluationLine['preferredQuoteState'], 'PREFERRED'>,
  CellText & { text: LocaleKey }
> = {
  NO_QUOTES_RECEIVED: {
    text: 'tender.evaluation.no-quotes-received',
    muted: false,
  },
  NO_PREFERRED_QUOTE: {
    text: 'tender.evaluation.no-preferred-quote',
    muted: true,
  },
  NOT_EVALUATED: { text: 'tender.quote.not-evaluated', muted: true },
};

/** Preferred quote: the supplier, or the line's state in words. */
export const preferredQuoteText = (line: EvaluationLine): CellText => {
  if (line.preferredQuoteState === 'PREFERRED' && line.preferredQuote)
    return { text: line.preferredQuote.supplierName, muted: false };
  const state =
    line.preferredQuoteState === 'PREFERRED'
      ? PREFERRED_STATE_TEXT.NO_PREFERRED_QUOTE
      : PREFERRED_STATE_TEXT[line.preferredQuoteState];
  return { text: t(state.text), muted: state.muted };
};

/** The preferred quote, while the line has one. */
export const preferredQuote = (line: EvaluationLine): PreferredQuote | null =>
  line.preferredQuoteState === 'PREFERRED' ? line.preferredQuote : null;

/** The preferred quote's manufacturer, packs, pack size and quantity: from
 *  the line's preferred quote, and blank on a line with none. */
export const manufacturerText = (line: EvaluationLine) =>
  preferredQuote(line)?.manufacturer;
export const offeredPacks = (line: EvaluationLine) =>
  preferredQuote(line)?.offeredNumberOfPacks;
export const offeredPackSize = (line: EvaluationLine) =>
  preferredQuote(line)?.offeredPackSize;
export const offeredQuantity = (line: EvaluationLine) =>
  preferredQuote(line)?.offeredQuantity;

/** The preferred quote's currency, shelf life and brand, for the columns that
 *  can be added. */
export const quotedCurrency = (line: EvaluationLine) =>
  preferredQuote(line)?.currencyCode;
export const shelfLifeText = (line: EvaluationLine) =>
  preferredQuote(line)?.shelfLife;
export const brandNameText = (line: EvaluationLine) =>
  preferredQuote(line)?.brandName;

/** "Not the cheapest" beside the preferred supplier, once the rates are
 *  confirmed. */
export const showsNotCheapest = (
  line: EvaluationLine,
  confirmed: boolean
): boolean =>
  confirmed && preferredQuote(line) !== null && line.preferredIsNotCheapest;

/** The Total column shows once any line has a preferred quote. */
export const showsTotalColumn = (summary: EvaluationSummary | undefined) =>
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

/**
 * The preferred quote's lead time and delivery, in weeks, then its lead time
 * comment: for a quote from Health Supply Hub that holds HSH's own words
 * wherever the weeks were read from other text (hsh rules § downloading).
 */
export const leadAndDeliveryText = (line: EvaluationLine): string => {
  const quote = preferredQuote(line);
  if (!quote) return '';
  const weeks = tPlural(
    'tender.quote.weeks',
    quote.manufacturerLeadTimeWeeks + quote.deliveryTimeWeeks
  );
  const comment = quote.leadTimeComment?.trim();
  return comment ? `${weeks} · ${comment}` : weeks;
};

const DELIVERY_METHOD: Record<
  NonNullable<PreferredQuote['deliveryMethod']>,
  LocaleKey
> = {
  AIR: 'tender.quote.delivery-method-air',
  ROAD: 'tender.quote.delivery-method-road',
  SEA: 'tender.quote.delivery-method-sea',
};

/** Sea, Air or Road; Not given for a quote from Health Supply Hub with none. */
export const deliveryMethodText = (line: EvaluationLine): string => {
  const quote = preferredQuote(line);
  if (!quote) return '';
  return t(
    quote.deliveryMethod
      ? DELIVERY_METHOD[quote.deliveryMethod]
      : 'tender.quote.delivery-method-not-given'
  );
};

/** Row marks: no quotes a warning, a preferred quote a success. */
export const lineTint = (
  line: EvaluationLine
): 'warning' | 'success' | undefined => {
  if (line.quoteCount === 0) return 'warning';
  return preferredQuote(line) ? 'success' : undefined;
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
  leadAndDelivery: 'leadAndDelivery',
  deliveryMethod: 'deliveryMethod',
  shelfLife: 'shelfLife',
  brandName: 'brandName',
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

/** The Show filter, as the filter bar holds it (`filter-input-show`). Present
 *  as null when the chip is on the bar with no view chosen. */
export type ShowFilter = { show?: LineView | null };

/** The tab opens on All lines, its Show chip on the bar. */
export const DEFAULT_SHOW: ShowFilter = { show: null };

const VIEW_LABEL: Record<Exclude<LineView, 'ALL_LINES'>, LocaleKey> = {
  LINES_WITH_NO_QUOTES: 'tender.evaluation.show-no-quotes',
  QUOTES_STILL_TO_EVALUATE: 'tender.evaluation.show-to-evaluate',
  NO_PREFERRED_QUOTE_YET: 'tender.evaluation.show-no-preferred',
  CHEAPEST_QUOTE_NOT_PREFERRED: 'tender.evaluation.show-cheapest-not-preferred',
};

/** The views about preferred quotes, which a direct-contracting tender
 *  doesn't offer (rules § direct contracting). */
const PREFERRED_VIEWS: readonly LineView[] = [
  'NO_PREFERRED_QUOTE_YET',
  'CHEAPEST_QUOTE_NOT_PREFERRED',
];

/** Whether Show offers a view: Cheapest quote not preferred only once the
 *  rates are confirmed, and no view about preferred quotes on a
 *  direct-contracting tender. */
const offersView = (
  view: LineView,
  confirmed: boolean,
  directContracting: boolean
): boolean =>
  (confirmed || view !== 'CHEAPEST_QUOTE_NOT_PREFERRED') &&
  !(directContracting && PREFERRED_VIEWS.includes(view));

/** The views Show offers. All lines is the empty choice. */
export const viewOptions = (
  confirmed: boolean,
  directContracting = false
): { value: Exclude<LineView, 'ALL_LINES'> | ''; label: string }[] => [
  { value: '', label: t('label.all-lines') },
  ...(Object.keys(VIEW_LABEL) as Exclude<LineView, 'ALL_LINES'>[])
    .filter(view => offersView(view, confirmed, directContracting))
    .map(view => ({ value: view, label: t(VIEW_LABEL[view]) })),
];

/** The view the list is read with: one Show doesn't offer reads as All
 *  lines. */
export const effectiveView = (
  show: ShowFilter,
  confirmed: boolean,
  directContracting = false
): LineView | undefined => {
  const view = show.show ?? undefined;
  if (!view || view === 'ALL_LINES') return undefined;
  return offersView(view, confirmed, directContracting) ? view : undefined;
};

/** The filter the list is read with: the view, and the search by item code
 *  or name. */
export const linesFilter = (
  show: ShowFilter,
  search: string,
  confirmed: boolean,
  directContracting = false
): LinesFilter => {
  const view = effectiveView(show, confirmed, directContracting);
  const itemCodeOrName = search.trim();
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
