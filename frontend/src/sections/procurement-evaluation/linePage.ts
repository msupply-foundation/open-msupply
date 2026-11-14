import {
  formatCurrency,
  formatNumber,
  t,
  tPlural,
  type LocaleKey,
} from '@/intl';
import type { DocumentFile } from '@/ui/elements/display/DocumentUploadPanel';
import { EMPTY_FIELD_VALUE } from '@/domain/customFields/display';
import { documentRows } from '../procurement/documents/tenderDocuments';
import type {
  TenderEvaluationDocumentsResult,
  TenderEvaluationLinePageFragment,
  TenderEvaluationLineQuoteFragment,
  TenderEvaluationLineVariables,
} from './evaluation.generated';
import type { TenderStatus } from './evaluateList';
import { isDirectContracting, type SourcingType } from './priceBlind';

/*
 * The line page (spec/procurement/evaluation ui-surface EV2, rules § comparing
 * quotes): what the line asks for, each quote's cells, the order the quotes
 * are read in, the pager, the breadcrumb's crumb, the details panel's
 * documents, and who may change what. Plain functions, so the rules are tested
 * without a DOM. The server works out every figure and sorts; this module
 * decides what is shown of it.
 */

export type LinePage = TenderEvaluationLinePageFragment;
export type PageLine = LinePage['line'];
export type LineQuote = TenderEvaluationLineQuoteFragment;
export type QuoteSort = NonNullable<TenderEvaluationLineVariables['sort']>;
export type QuoteSortKey = QuoteSort['key'];

type TenderNode = Extract<
  TenderEvaluationDocumentsResult['tender'],
  { __typename: 'TenderNode' }
>;
export type EvaluationDocuments = Pick<
  TenderNode,
  'itemSpecific' | 'fromSupplier'
>;

const DASH = '—';

// ── The title row ───────────────────────────────────────────────────────────

/** The breadcrumb's last crumb: "Line n". (`label.line`, which ui-surface
 *  cites, carries a `{{line, number}}` format the app's translator doesn't
 *  read.) */
export const lineCrumb = (lineNumber: number): string =>
  t('tender.evaluation.line-crumb', { line: formatNumber(lineNumber) });

/** The title: the item's name as the line holds it, else the item's own. */
export const lineTitle = (line: PageLine): string =>
  line.itemName ?? line.item.name;

/**
 * Whether the read line has a page to show: a line with no quotes can't be
 * opened (it has no place among the lines with quotes), so a link to one
 * returns to the list.
 */
export const opensLinePage = (page: LinePage): boolean =>
  page.position !== null;

/** "n quotes", muted after the title. */
export const quoteCountText = (line: PageLine): string =>
  tPlural('tender.quote.n-quotes', line.quoteCount);

/**
 * What the line page reads the line by, serialised so an equal read never
 * refetches. The time the rates were last confirmed is part of it: the
 * server works out every figure and rank from the rates, so a change of rate
 * re-reads the line, and the page shows the ranks it answers with.
 */
export const lineReadKey = (read: {
  storeId: string;
  tenderId: string;
  tenderLineId: string;
  sort: QuoteSort;
  ratesConfirmedAt: string | null | undefined;
}): string =>
  JSON.stringify({
    storeId: read.storeId,
    tenderId: read.tenderId,
    tenderLineId: read.tenderLineId,
    sort: read.sort,
    rates: read.ratesConfirmedAt ?? null,
  });

/** The quotes table's rows: one per quote, in the order the server read
 *  them. */
export const quoteRows = (page: LinePage | undefined): LineQuote[] =>
  page?.line.quotes ?? [];

/** Previous line and Next line: the lines with quotes either side, passing
 *  over lines with none; undefined at either end, where the arrow is
 *  disabled. */
export const pagerTargets = (
  page: LinePage
): { previous: string | undefined; next: string | undefined } => ({
  previous: page.previousLineId ?? undefined,
  next: page.nextLineId ?? undefined,
});

/** The pager: "n of m", the line's place among the lines with quotes. */
export const pagerText = (page: LinePage): string =>
  page.position === null
    ? ''
    : t('tender.n-of-total', {
        count: page.position,
        total: page.linesWithQuotes,
      });

// ── What the line asks for ──────────────────────────────────────────────────

const quantity = (value: number): string => formatNumber(value);

/**
 * Requested: "pack size × packs = total unit", or the total alone for a line
 * with no pack size.
 */
export const requestedText = (line: PageLine): string => {
  const unit = line.unitName ?? '';
  const total = line.totalQuantity;
  if (line.packSize !== null && line.numberOfPacks !== null)
    return t('tender.evaluation.requested-summary', {
      packSize: quantity(line.packSize),
      packs: quantity(line.numberOfPacks),
      total: quantity(total ?? line.packSize * line.numberOfPacks),
      unit,
    }).trim();
  return total === null ? DASH : `${quantity(total)} ${unit}`.trim();
};

/** The specification, or a dash. */
export const specificationText = (line: PageLine): string =>
  line.productSpecifications || DASH;

// ── The quotes table ────────────────────────────────────────────────────────

/** The quote table's column ids (e2e/TESTIDS.md › Procurement › Evaluate). */
export const QUOTE_COLUMN = {
  supplier: 'supplier',
  product: 'product',
  quantity: 'quantity',
  supplierComment: 'supplierComment',
  unitCost: 'unitCost',
  total: 'total',
  priceAdjustmentPercent: 'priceAdjustmentPercent',
  adjustedUnitCost: 'adjustedUnitCost',
  rank: 'rank',
  evaluatorComment: 'evaluatorComment',
  decision: 'decision',
} as const;

/**
 * The widths (rem) of the columns shown price blind. Together with the
 * Decision column (judging.ts › decisionWidthRem) they fit the 1180px a
 * desktop screen gives the table at 1440 wide with the app menu open and the
 * details panel closed, so judging a line needs no sideways scrolling
 * (ui-surface EV2 › Quotes).
 */
export const QUOTE_WIDTH_REM = {
  supplier: 11,
  product: 11.5,
  quantity: 10.5,
  supplierComment: 9.5,
  evaluatorComment: 11.5,
} as const;

export type QuoteColumnId = (typeof QUOTE_COLUMN)[keyof typeof QUOTE_COLUMN];

/** Each column's sort, by its first line (the server's sort fields). */
export const QUOTE_SORT_KEY: Record<QuoteColumnId, QuoteSortKey> = {
  supplier: 'supplierName',
  product: 'product',
  quantity: 'quantity',
  supplierComment: 'supplierComment',
  unitCost: 'unitCost',
  total: 'total',
  priceAdjustmentPercent: 'priceAdjustment',
  adjustedUnitCost: 'adjustedUnitCost',
  rank: 'rank',
  evaluatorComment: 'evaluatorComment',
  decision: 'decision',
};

/** The columns shown only with prices: every price-derived figure and the
 *  rank. */
const PRICE_COLUMNS: readonly QuoteColumnId[] = [
  'unitCost',
  'total',
  'priceAdjustmentPercent',
  'adjustedUnitCost',
  'rank',
];

const PRICE_SORT_KEYS: readonly QuoteSortKey[] = PRICE_COLUMNS.map(
  id => QUOTE_SORT_KEY[id]
);

/** A quote is acceptable once judged so; a preferred quote is acceptable. */
export const isAcceptable = (quote: LineQuote): boolean =>
  quote.evaluationOutcome === 'ACCEPTABLE';

/**
 * Which columns show: price blind, none of the price columns; with prices,
 * all of them, the rank once a quote is acceptable.
 */
export const quoteColumnVisibility = (
  showPrices: boolean,
  quotes: readonly LineQuote[]
): Record<QuoteColumnId, boolean> => ({
  supplier: true,
  product: true,
  quantity: true,
  supplierComment: true,
  unitCost: showPrices,
  total: showPrices,
  priceAdjustmentPercent: showPrices,
  adjustedUnitCost: showPrices,
  rank: showPrices && quotes.some(isAcceptable),
  evaluatorComment: true,
  decision: true,
});

/** Whether a column is shown with prices only. */
export const isPriceColumn = (id: QuoteColumnId): boolean =>
  PRICE_COLUMNS.includes(id);

/**
 * The order the quotes are read in: the user's sort, unless it is a price
 * column while price blind; otherwise from the lowest adjusted unit cost with
 * prices, and by supplier name price blind.
 */
export const quoteSort = (
  userSort: QuoteSort | undefined,
  showPrices: boolean
): QuoteSort => {
  if (userSort && (showPrices || !PRICE_SORT_KEYS.includes(userSort.key)))
    return userSort;
  return showPrices
    ? { key: 'adjustedUnitCost', desc: false }
    : { key: 'supplierName', desc: false };
};

// The cells. Each holds two facts, the second muted beneath.

/** The product's maker: "Manufacturer · brand, country of origin". */
export const productText = (quote: LineQuote): string => {
  const maker = [quote.manufacturer, quote.brandName]
    .filter(Boolean)
    .join(' · ');
  return quote.countryOfOrigin
    ? `${maker}, ${quote.countryOfOrigin}`
    : maker || DASH;
};

const DELIVERY_METHOD: Record<LineQuote['deliveryMethod'], LocaleKey> = {
  AIR: 'tender.quote.delivery-method-air',
  ROAD: 'tender.quote.delivery-method-road',
  SEA: 'tender.quote.delivery-method-sea',
};

export const deliveryMethodText = (quote: LineQuote): string =>
  t(DELIVERY_METHOD[quote.deliveryMethod]);

/** "n + n wk lead + delivery, method". */
export const leadTimeShortText = (quote: LineQuote): string =>
  t('tender.evaluation.product-lead-time', {
    lead: quote.manufacturerLeadTimeWeeks,
    delivery: quote.deliveryTimeWeeks,
    method: deliveryMethodText(quote),
  });

/** "n weeks to make, n weeks to deliver, by method". */
export const leadTimeText = (quote: LineQuote): string =>
  t('tender.evaluation.lead-time-value', {
    make: quote.manufacturerLeadTimeWeeks,
    deliver: quote.deliveryTimeWeeks,
    method: deliveryMethodText(quote),
  });

/** "offered quantity unit (pack size × packs)". */
export const quantityText = (line: PageLine, quote: LineQuote): string =>
  t('tender.evaluation.quantity-summary', {
    quantity: quantity(quote.offeredQuantity),
    unit: line.unitName ?? '',
    packSize: quantity(quote.offeredPackSize),
    packs: quantity(quote.offeredNumberOfPacks),
  }).replace(/ {2,}/g, ' ');

/** "shelf life shelf life", or nothing when the quote gives none. */
export const shelfLifeText = (quote: LineQuote): string =>
  quote.shelfLife
    ? t('tender.evaluation.shelf-life-value', { shelfLife: quote.shelfLife })
    : '';

/** The quote offers another pack size than the line asks for. */
export const packDiffers = (line: PageLine, quote: LineQuote): boolean =>
  line.packSize !== null && quote.offeredPackSize !== line.packSize;

/** The quote offers less than the line's requested total quantity. */
export const isShort = (line: PageLine, quote: LineQuote): boolean =>
  line.totalQuantity !== null && quote.offeredQuantity < line.totalQuantity;

/** The Documents button's words: "Documents (n)". */
export const documentsButtonText = (quote: LineQuote): string =>
  t('tender.evaluation.documents-count', {
    count: formatNumber(documentCount(quote)),
  });

/** How many documents the quote and its supplier have; 0 shows nothing. */
export const documentCount = (quote: LineQuote): number =>
  quote.documentsCount + quote.supplierDocumentsCount;

// Prices. Shown only once the rates are confirmed, in the store's currency.

/** The unit cost in the store's currency. */
export const unitCostText = (quote: LineQuote, home: string): string =>
  quote.unitCost === null ? DASH : formatCurrency(quote.unitCost, home, 6);

/** The total in the store's currency. */
export const totalText = (quote: LineQuote, home: string): string =>
  quote.totalInStoreCurrency === null
    ? DASH
    : formatCurrency(quote.totalInStoreCurrency, home);

/** The adjusted unit cost in the store's currency. */
export const adjustedUnitCostText = (quote: LineQuote, home: string): string =>
  quote.adjustedUnitCost === null
    ? DASH
    : formatCurrency(quote.adjustedUnitCost, home, 6);

/** The price adjustment, "n%". */
export const adjustmentText = (quote: LineQuote): string =>
  `${formatNumber(quote.priceAdjustmentPercent)}%`;

/** The rank, or a dash for a quote that has none. */
export const rankText = (quote: LineQuote): string =>
  quote.rank === null ? DASH : String(quote.rank);

/** Lowest shows with prices only. */
export const showsLowest = (quote: LineQuote, showPrices: boolean): boolean =>
  showPrices && quote.isLowest;

/** "Unit cost (USD)", "Total (USD)", "Adjusted unit cost (USD)". */
export const unitCostHeader = (home: string): string =>
  t('tender.evaluation.unit-cost-in-currency', { currency: home });
export const totalHeader = (home: string): string =>
  t('tender.evaluation.total-in-currency', { currency: home });
export const adjustedUnitCostHeader = (home: string): string =>
  t('tender.evaluation.adjusted-unit-cost', { currency: home });

// ── The decision ────────────────────────────────────────────────────────────

export type Decision =
  'PREFERRED' | 'ACCEPTABLE' | 'DISQUALIFIED' | 'NOT_EVALUATED';

export const decisionOf = (quote: LineQuote): Decision =>
  quote.isPreferred ? 'PREFERRED' : quote.evaluationOutcome;

const DECISION_WORD: Record<Decision, LocaleKey> = {
  PREFERRED: 'tender.quote.preferred',
  ACCEPTABLE: 'tender.quote.acceptable',
  DISQUALIFIED: 'tender.quote.disqualified',
  NOT_EVALUATED: 'tender.quote.not-evaluated',
};

/** The decision in words. */
export const decisionText = (quote: LineQuote): string =>
  t(DECISION_WORD[decisionOf(quote)]);

/** Row marks: acceptable and preferred tinted as a success, disqualified as
 *  an error. The words say the same (decisionText). */
export const quoteTint = (
  quote: LineQuote
): 'success' | 'error' | undefined => {
  switch (decisionOf(quote)) {
    case 'PREFERRED':
    case 'ACCEPTABLE':
      return 'success';
    case 'DISQUALIFIED':
      return 'error';
    default:
      return undefined;
  }
};

/** The preferred row has a bar down its edge too. */
export const quoteAccent = (quote: LineQuote): 'success' | undefined =>
  quote.isPreferred ? 'success' : undefined;

// ── Who may change what ─────────────────────────────────────────────────────

const EVALUATION_OPEN: readonly TenderStatus[] = [
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

/**
 * Whether the decisions, ranks, adjustments, comments and note can be changed
 * (rules § editing by status, § abilities): with the "create and edit
 * tenders" ability, from Responses Received once the response deadline has
 * passed, until Finalised.
 */
export const evaluationEditable = (
  status: TenderStatus,
  canMutate: boolean,
  deadline: string | null,
  now: Date
): boolean => {
  if (!canMutate || !EVALUATION_OPEN.includes(status)) return false;
  if (status !== 'RESPONSES_RECEIVED') return true;
  return !!deadline && new Date(deadline).getTime() <= now.getTime();
};

/**
 * Change quote shows to a user with the "change suppliers' quotes" ability
 * while changing quotes is available (sourcing rules § editing by status).
 */
export const canChangeQuote = (
  status: TenderStatus,
  canMutateQuotes: boolean
): boolean => canMutateQuotes && EVALUATION_OPEN.includes(status);

export type ChangeQuoteAction = {
  shown: boolean;
  /** Why it is disabled; undefined while it is enabled. */
  disabledReason?: string;
};

/**
 * Change quote in a quote's details. Its window shows the price per pack, so
 * while the line's prices aren't shown it is disabled, with the reason beside
 * it (rules § price blind evaluation, ui-standards § blocked affordances): the
 * user can confirm a direct-contracting tender's rates, or turn on Show
 * prices, on the same page.
 */
export const changeQuoteAction = (line: {
  status: TenderStatus;
  canMutateQuotes: boolean;
  showPrices: boolean;
  sourcingType: SourcingType;
  ratesConfirmed: boolean;
}): ChangeQuoteAction => ({
  shown: canChangeQuote(line.status, line.canMutateQuotes),
  disabledReason: line.showPrices
    ? undefined
    : isDirectContracting(line.sourcingType) && !line.ratesConfirmed
      ? t('tender.evaluation.change-quote-rates-unconfirmed')
      : t('tender.evaluation.change-quote-price-blind'),
});

/** Rank cheapest first: on a line ranked by hand, with prices, while the
 *  ranks can be changed. */
export const showsRankCheapestFirst = (
  line: PageLine,
  showPrices: boolean,
  editable: boolean
): boolean => showPrices && editable && line.isRankedByHand;

// ── The details panel ───────────────────────────────────────────────────────

export type PriceDetail = { label: string; value: string };

/**
 * A line detail's text, or a dash when it is empty, since a blank beside a
 * label reads as a rendering fault (spec/ui-standards detail-views).
 */
export const detailText = (value: string | null | undefined): string =>
  value || EMPTY_FIELD_VALUE;

/** The quote's own documents: its photos and attachments for this line. */
export const quoteDocumentRows = (
  documents: EvaluationDocuments | undefined,
  quote: LineQuote
): DocumentFile[] =>
  documentRows(
    (documents?.itemSpecific ?? []).filter(
      document => document.tenderQuoteId === quote.id
    ),
    { canRemove: false }
  );

/** The supplier's documents, for the whole quote. */
export const supplierDocumentRows = (
  documents: EvaluationDocuments | undefined,
  quote: LineQuote
): DocumentFile[] =>
  documentRows(
    (documents?.fromSupplier ?? []).filter(
      document => document.tenderSupplierId === quote.tenderSupplierId
    ),
    { canRemove: false }
  );

/** The quote the panel shows, while it is still one of the line's. */
export const openQuote = (
  quotes: readonly LineQuote[],
  quoteId: string | undefined
): LineQuote | undefined =>
  quoteId === undefined ? undefined : quotes.find(q => q.id === quoteId);

/** The Evaluate list, where the tender's crumb returns while a line is open. */
export const evaluateListPath = (storeId: string, tenderId: string): string =>
  `/${storeId}/replenishment/procurement/${tenderId}?tab=evaluate`;

/** A line's page. */
export const linePath = (
  storeId: string,
  tenderId: string,
  lineId: string
): string => `${evaluateListPath(storeId, tenderId)}&line=${lineId}`;
