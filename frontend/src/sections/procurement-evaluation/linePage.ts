import {
  formatCurrency,
  formatNumber,
  t,
  tPlural,
  type LocaleKey,
} from '@/intl';
import type { DocumentFile } from '@/ui/elements/display/DocumentUploadPanel';
import { deliveryMethodText as deliveryMethod } from '@/sections/procurement/deliveryMethod';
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

// The line page's saves, for the header's save status (saveTracker.ts). A
// decision or a rank shows the line as the server keeps it, so a re-read of
// the line, or a save's answer (the whole line), redraws it. A comment or the
// note keeps the user's typing when refused, so only saving it again or
// leaving the line puts it right.
export const lineScope = (lineId: string) => `evaluate:${lineId}`;
export const shownScope = (lineId: string) => `${lineScope(lineId)}:shown`;
export const typedScope = (lineId: string) => `${lineScope(lineId)}:typed`;

/**
 * The saves a read of `lineId` puts right once it lands, for the header's
 * save status. Arriving at a line (the page opening, or the pager moving to
 * it) shows every box as the server keeps it, comments and note too, so all
 * of the line's failures go, including one that came after the line was
 * left. A re-read of the line already on screen (a sort, new rates, a
 * rejected rank) leaves the comments and note holding what was typed, so only
 * its decisions and ranks.
 */
export const lineReadScope = (
  lineId: string,
  onScreen: string | undefined
): string => (lineId === onScreen ? shownScope(lineId) : lineScope(lineId));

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

/**
 * The quote table's column ids (e2e/TESTIDS.md › Procurement › Evaluate), in
 * the table's order: the fields a supplier fills in on the quote template, in
 * its order, with the prices before the supplier identifier, then the
 * evaluators' own (ui-surface EV2 › Quotes).
 */
export const QUOTE_COLUMN = {
  supplier: 'supplier',
  manufacturer: 'manufacturer',
  packSize: 'packSize',
  quantity: 'quantity',
  shelfLife: 'shelfLife',
  deliveryTime: 'deliveryTime',
  deliveryMethod: 'deliveryMethod',
  supplierComment: 'supplierComment',
  unitCost: 'unitCost',
  total: 'total',
  // TO-DO: the price adjustment isn't offered in v1 (#2608, rules § adjusted
  // price). If it returns, it is a read-only comparison with a benchmark
  // quote ("vs benchmark"), not an input. The +/- % and Adjusted unit cost
  // columns, with the input, are in EvaluateLine.tsx at 861e35e1a5; the
  // helpers they used (QuoteAdjustment, adjustment.ts, adjustedUnitCostText)
  // are still here.
  supplierReference: 'supplierReference',
  decision: 'decision',
  evaluatorComment: 'evaluatorComment',
  rank: 'rank',
} as const;

/** The columns' widths (rem), each sized to what its cells hold. */
export const QUOTE_WIDTH_REM = {
  supplier: 11,
  manufacturer: 10,
  packSize: 7.5,
  quantity: 9,
  shelfLife: 9.5,
  deliveryTime: 7.5,
  deliveryMethod: 7.5,
  supplierComment: 11,
  supplierReference: 9,
  /** The Note's icon button, at the decision buttons' size. */
  evaluatorComment: 4.5,
} as const;

export type QuoteColumnId = (typeof QUOTE_COLUMN)[keyof typeof QUOTE_COLUMN];

/** Each column's sort, by what its cell shows first (the server's sort
 *  fields). The delivery time is free text, so it isn't sorted (sourcing
 *  rules § a quote's details). */
export const QUOTE_SORT_KEY: Record<
  Exclude<QuoteColumnId, 'deliveryTime'>,
  QuoteSortKey
> = {
  supplier: 'supplierName',
  manufacturer: 'product',
  packSize: 'packSize',
  quantity: 'quantity',
  shelfLife: 'shelfLife',
  deliveryMethod: 'deliveryMethod',
  supplierComment: 'supplierComment',
  unitCost: 'unitCost',
  total: 'total',
  supplierReference: 'supplierReference',
  decision: 'decision',
  evaluatorComment: 'evaluatorComment',
  rank: 'rank',
};

/** The columns shown only with prices. */
const PRICE_COLUMNS = [
  'unitCost',
  'total',
] as const satisfies readonly QuoteColumnId[];

/**
 * The sorts that need prices: the price columns', and the rank's, which
 * follows cost and so would give the order of costs away.
 */
const PRICE_SORT_KEYS: readonly QuoteSortKey[] = [
  ...PRICE_COLUMNS.map(id => QUOTE_SORT_KEY[id]),
  'adjustedUnitCost',
  'priceAdjustment',
  'rank',
];

/** A quote is acceptable once judged so; a preferred quote is acceptable. */
export const isAcceptable = (quote: LineQuote): boolean =>
  quote.evaluationOutcome === 'ACCEPTABLE';

/** Which columns show: the price columns with prices only, the rest always.
 *  Pref · Rank keeps its place price blind, so nothing moves when prices
 *  show. */
export const quoteColumnVisibility = (
  showPrices: boolean
): Record<QuoteColumnId, boolean> => ({
  supplier: true,
  manufacturer: true,
  packSize: true,
  quantity: true,
  shelfLife: true,
  deliveryTime: true,
  deliveryMethod: true,
  supplierComment: true,
  unitCost: showPrices,
  total: showPrices,
  supplierReference: true,
  decision: true,
  evaluatorComment: true,
  rank: true,
});

/** Whether a column is shown with prices only. */
export const isPriceColumn = (id: QuoteColumnId): boolean =>
  (PRICE_COLUMNS as readonly QuoteColumnId[]).includes(id);

/**
 * The columns pinned while the rest scroll sideways: the supplier at the
 * start; the decision, the note and the rank at the end, so the verdict stays
 * in reach while the quote's details scroll.
 */
export const QUOTE_PINNING = {
  left: [QUOTE_COLUMN.supplier],
  right: [
    QUOTE_COLUMN.decision,
    QUOTE_COLUMN.evaluatorComment,
    QUOTE_COLUMN.rank,
  ],
};

/** Whether a sort can be used: a sort that needs prices only with prices. */
export const sortOffered = (key: QuoteSortKey, showPrices: boolean): boolean =>
  showPrices || !PRICE_SORT_KEYS.includes(key);

/**
 * The order the quotes are read in: the user's sort, unless it needs prices
 * while price blind; otherwise by Pref · Rank with prices, the preferred
 * quote first and unranked quotes last, and by supplier name price blind.
 */
export const quoteSort = (
  userSort: QuoteSort | undefined,
  showPrices: boolean
): QuoteSort => {
  if (userSort && sortOffered(userSort.key, showPrices)) return userSort;
  return showPrices
    ? { key: 'rank', desc: false }
    : { key: 'supplierName', desc: false };
};

// The cells. A number shows with the line's unit as it is set up, never
// pluralised (#666).

/** The product's maker: the linked manufacturer's name, or as the supplier
 *  wrote it (sourcing rules § manufacturers). */
export const productText = (quote: LineQuote): string =>
  quote.manufacturerName || DASH;

/** An amount of the item: "4,000 Vial". */
const amountText = (line: PageLine, amount: number): string =>
  `${quantity(amount)} ${line.unitName ?? ''}`.trim();

/** The offered pack size with its unit: "50 Vial". */
export const packSizeText = (line: PageLine, quote: LineQuote): string =>
  amountText(line, quote.offeredPackSize);

/** The offered quantity with its unit: "4,000 Vial". */
export const offeredQuantityText = (line: PageLine, quote: LineQuote): string =>
  amountText(line, quote.offeredQuantity);

/** The offered number of packs: "80 packs". */
export const packsText = (quote: LineQuote): string =>
  tPlural('tender.evaluation.n-packs', quote.offeredNumberOfPacks, {
    count: quantity(quote.offeredNumberOfPacks),
  });

/** The details panel's Packs: "80 packs of 50 Vial". */
export const packsOfText = (line: PageLine, quote: LineQuote): string =>
  tPlural('tender.evaluation.packs-of', quote.offeredNumberOfPacks, {
    count: quantity(quote.offeredNumberOfPacks),
    packSize: packSizeText(line, quote),
  });

/** The delivery time as the supplier gave it, or a dash. */
export const deliveryTimeText = (quote: LineQuote): string =>
  quote.deliveryTime || DASH;

/** Sea, Air or Road in the user's language, or as the supplier gave it. */
export const deliveryMethodText = (quote: LineQuote): string =>
  deliveryMethod(quote.deliveryMethod);

/** The quote offers another pack size than the line asks for. */
export const packDiffers = (line: PageLine, quote: LineQuote): boolean =>
  line.packSize !== null && quote.offeredPackSize !== line.packSize;

/** The quote offers less than the line's requested total quantity. */
export const isShort = (line: PageLine, quote: LineQuote): boolean =>
  line.totalQuantity !== null && quote.offeredQuantity < line.totalQuantity;

/** The quote offers more than the line's requested total quantity. */
export const isOver = (line: PageLine, quote: LineQuote): boolean =>
  line.totalQuantity !== null && quote.offeredQuantity > line.totalQuantity;

/** The packs line under the offered quantity: not for single units, where
 *  "1 pack" under "1 Ampoule" says the same thing twice. */
export const showsPacks = (quote: LineQuote): boolean =>
  quote.offeredPackSize !== 1;

/**
 * The line's required shelf life in months, when the quote has less (rules
 * § comparing quotes); undefined when it has enough, or when either can't be
 * read from its text. The server reads both.
 */
export const shelfLifeShortOf = (
  line: PageLine,
  quote: LineQuote
): number | undefined => {
  const required = line.requiredShelfLifeMonths;
  const offered = quote.shelfLifeMonths;
  return required !== null && offered !== null && offered < required
    ? required
    : undefined;
};

/** The flag on a quote with too little shelf life: "Under 24 months". */
export const underMonthsText = (months: number): string =>
  tPlural('tender.evaluation.under-months', months, {
    count: quantity(months),
  });

/** The quote's shelf life or expiry as the supplier gave it, or a dash. */
export const shelfLifeText = (quote: LineQuote): string =>
  quote.shelfLife || DASH;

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

/**
 * Show prices is the primary button once every quote on the line is
 * acceptable or disqualified: what is left, ranking and the preferred quote,
 * needs prices. Before that it stays secondary, so it doesn't pull evaluators
 * off judging the quotes price blind.
 */
export const showPricesIsNextStep = (quotes: readonly LineQuote[]): boolean =>
  quotes.length > 0 &&
  quotes.every(quote => quote.evaluationOutcome !== 'NOT_EVALUATED');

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
