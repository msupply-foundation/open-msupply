import { t, type LocaleKey } from '@/intl';
// The tender status words and a quote's price text are procurement's, not
// this screen's: the Quotes tab only lists that vertical's records
// (spec/names ui-surface S4 — named, not owned).
import { tenderStatusLabel } from '@/sections/procurement/frame/tenderStatus';
import type { TenderStatus } from '@/sections/procurement/frame/tenderSteps';
import { quotedPriceText } from '@/sections/procurement/quotePrice';
import type { SupplierTenderQuotesResult } from '../names.generated';

// The supplier detail page's tabs and its Quotes tab (spec/names ui-surface
// S4; which quotes are listed and who sees the tab are
// spec/procurement/sourcing rules › the supplier's Quotes tab). Kept
// framework-free for unit testing.

export type SupplierTab =
  'details' | 'custom-fields' | 'purchase-orders' | 'quotes' | 'contacts';

export type QuotesTabAccess = {
  /** Tenders are run only on the central server. */
  isCentralServer: boolean;
  /** "view tenders" in the active store. */
  canViewTenders: boolean;
  /** "view suppliers' quotes" in the active store. */
  canViewQuotes: boolean;
  /** The supplier is itself a store, which can't be invited to a tender. */
  isInternal: boolean;
};

/**
 * Whether the Quotes tab is shown: on the central server, to a user who can
 * view tenders and suppliers' quotes, and not for a supplier that is itself a
 * store (OMS-REG-PRCM-SRC-11.4/.5/.6/.11).
 */
export const showsQuotesTab = (access: QuotesTabAccess): boolean =>
  access.isCentralServer &&
  access.canViewTenders &&
  access.canViewQuotes &&
  !access.isInternal;

/**
 * The page's tabs in S4's order: Details · Custom fields · Purchase orders
 * (external suppliers only) · Quotes (when shown) · Contacts.
 */
export const supplierTabs = (opts: {
  isInternal: boolean;
  showsQuotes: boolean;
}): SupplierTab[] => [
  'details',
  'custom-fields',
  ...(opts.isInternal ? [] : (['purchase-orders'] as const)),
  ...(opts.showsQuotes ? (['quotes'] as const) : []),
  'contacts',
];

/**
 * The tab the page shows for the URL's `?tab=`. A link to a tab the page
 * doesn't show for this supplier or user (an internal supplier's Purchase
 * orders, a Quotes tab the user can't see) lands on Details, the default.
 */
export const resolveSupplierTab = (
  param: string | undefined,
  tabs: readonly SupplierTab[]
): SupplierTab => tabs.find(tab => tab === param) ?? 'details';

// ── The table ───────────────────────────────────────────────────────────────

export type SupplierQuoteNode =
  SupplierTenderQuotesResult['supplierTenderQuotes']['nodes'][number];

/** One row of the Quotes tab; each column's id is its field (TESTIDS.md). */
export type SupplierQuoteRow = {
  id: string;
  tenderId: string;
  tender: string;
  tenderStatus: string;
  /** The wire status, for the chip's colour; `tenderStatus` is its word. */
  status: TenderStatus;
  lineNumber: number;
  itemCode: string;
  itemName: string;
  packSize: number;
  numberOfPacks: number;
  pricePerPack: string;
  manufacturer: string;
  dateResponded: string | null;
  evaluation: string;
};

/** The columns in S4's order, by id. */
export const QUOTE_COLUMNS = [
  'tender',
  'tenderStatus',
  'lineNumber',
  'itemCode',
  'itemName',
  'packSize',
  'numberOfPacks',
  'pricePerPack',
  'manufacturer',
  'dateResponded',
  'evaluation',
] as const satisfies readonly (keyof SupplierQuoteRow)[];

/**
 * The tender as its number and, when it has one, its description, joined as
 * the catalogue words it, so a language can order or punctuate the two.
 */
export const tenderText = (
  number: number,
  description: string | null
): string =>
  description
    ? t('tender.supplier-quotes.tender-label', { number, description })
    : String(number);

type Decision = 'PREFERRED' | 'ACCEPTABLE' | 'DISQUALIFIED' | 'NOT_EVALUATED';

const DECISION_WORD: Record<Decision, LocaleKey> = {
  PREFERRED: 'tender.quote.preferred',
  ACCEPTABLE: 'tender.quote.acceptable',
  DISQUALIFIED: 'tender.quote.disqualified',
  NOT_EVALUATED: 'tender.quote.not-evaluated',
};

/**
 * The quote's evaluation: not evaluated, acceptable or disqualified, or
 * preferred (a preferred quote is an acceptable one), as the Evaluate line
 * page words it.
 */
export const evaluationText = (
  quote: Pick<SupplierQuoteNode['quote'], 'evaluationOutcome' | 'isPreferred'>
): string =>
  t(DECISION_WORD[quote.isPreferred ? 'PREFERRED' : quote.evaluationOutcome]);

/**
 * The rows, one per quote, in the order the server gives them: already the
 * newest tender's first and each tender's in line order, at every status and
 * of every kind of tender (OMS-REG-PRCM-SRC-11.1/.2/.3/.10). Not re-sorted.
 * A price carries its currency's code when that isn't the store's (`home`),
 * as on the Evaluate line page, so an AUD and a USD quote read apart.
 */
export const supplierQuoteRows = (
  nodes: readonly SupplierQuoteNode[],
  home: string
): SupplierQuoteRow[] =>
  nodes.map(node => ({
    id: node.quote.id,
    tenderId: node.tenderId,
    tender: tenderText(node.tenderNumber, node.tenderDescription),
    tenderStatus: tenderStatusLabel(node.tenderStatus),
    status: node.tenderStatus,
    lineNumber: node.quote.lineNumber,
    itemCode: node.quote.itemCode,
    itemName: node.quote.itemName,
    packSize: node.quote.offeredPackSize,
    numberOfPacks: node.quote.offeredNumberOfPacks,
    // In the currency the supplier quoted in.
    pricePerPack: quotedPriceText(node.quote, home),
    manufacturer: node.quote.manufacturerName,
    dateResponded: node.dateResponded,
    evaluation: evaluationText(node.quote),
  }));

/** Selecting a quote opens its tender, as the tenders list does. */
export const tenderPath = (storeId: string, tenderId: string): string =>
  `/${storeId}/replenishment/procurement/${tenderId}`;
