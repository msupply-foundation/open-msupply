import {
  formatNumber,
  homeCurrency,
  localisedDateTime,
  t,
  tPlural,
} from '@/intl';
import { quotedPriceText } from '@/sections/procurement/quotePrice';
import type { TenderStatus } from './invitedSuppliers';
import type {
  DeleteTenderQuoteResult,
  TenderQuoteChangesResult,
  TenderQuoteDetailFragment,
} from './tenderSuppliers.generated';

// The quote window (spec/procurement/sourcing ui-surface SR4, rules §
// changing a supplier's quotes, § editing by status): the quote in full, its
// changes from the log, and when Change quote and Delete quote are offered.

export type QuoteDetail = TenderQuoteDetailFragment;

// ── The header ──────────────────────────────────────────────────────────────

/** "Line _n_ · _item code_ · from _supplier_", under the item name. */
export const quoteSubtitle = (quote: QuoteDetail): string =>
  t('tender.sourcing.quote-subtitle', {
    line: quote.lineNumber,
    code: quote.itemCode,
    supplier: quote.supplierName,
  });

// ── The details ─────────────────────────────────────────────────────────────

export type QuoteValue = {
  /** The quote's field, for the value's test id. */
  field: string;
  label: string;
  value: string;
};

export type QuoteSections = {
  offer: QuoteValue[];
  product: QuoteValue[];
  logistics: QuoteValue[];
  supplierComment: QuoteValue;
};

/** Whole weeks, as "6 weeks". */
export const weeksText = (weeks: number): string =>
  tPlural('tender.quote.weeks', weeks);

/**
 * A delivery method as it reads: Sea, Air or Road, or Not given for a quote
 * from Health Supply Hub whose method reads as none of them (hsh rules
 * § downloading quotes).
 */
export const deliveryMethodText = (
  method: QuoteDetail['deliveryMethod']
): string => {
  switch (method) {
    case null:
      return t('tender.quote.delivery-method-not-given');
    case 'SEA':
      return t('tender.quote.delivery-method-sea');
    case 'AIR':
      return t('tender.quote.delivery-method-air');
    case 'ROAD':
      return t('tender.quote.delivery-method-road');
  }
};

/**
 * Every detail of the quote, as read-only values labelled as the Change quote
 * window labels them (SR5): Offer, Product and Logistics, then the supplier's
 * comment. Optional text the supplier didn't give reads as nothing. The price
 * per pack carries its currency's code when that isn't the store's (`home`).
 */
export const quoteSections = (
  quote: QuoteDetail,
  home: string = homeCurrency()
): QuoteSections => ({
  offer: [
    {
      field: 'offeredNumberOfPacks',
      label: t('tender.quote.offered-packs'),
      value: formatNumber(quote.offeredNumberOfPacks),
    },
    {
      field: 'offeredPackSize',
      label: t('tender.quote.offered-pack-size'),
      value: formatNumber(quote.offeredPackSize),
    },
    {
      field: 'pricePerPack',
      label: t('label.price-per-pack'),
      value: quotedPriceText(quote, home),
    },
    {
      field: 'supplierReference',
      label: t('label.supplier-reference'),
      value: quote.supplierReference ?? '',
    },
  ],
  product: [
    {
      field: 'manufacturer',
      label: t('label.manufacturer'),
      value: quote.manufacturer,
    },
    {
      field: 'brandName',
      label: t('tender.quote.brand'),
      value: quote.brandName ?? '',
    },
    {
      field: 'countryOfOrigin',
      label: t('tender.quote.country-of-origin'),
      value: quote.countryOfOrigin ?? '',
    },
    {
      field: 'shelfLife',
      label: t('tender.quote.shelf-life-or-expiry'),
      value: quote.shelfLife,
    },
  ],
  logistics: [
    {
      field: 'manufacturerLeadTimeWeeks',
      label: t('tender.quote.manufacturer-lead-time'),
      value: weeksText(quote.manufacturerLeadTimeWeeks),
    },
    {
      field: 'deliveryTimeWeeks',
      label: t('tender.quote.delivery-time'),
      value: weeksText(quote.deliveryTimeWeeks),
    },
    {
      field: 'deliveryMethod',
      label: t('tender.quote.delivery-method'),
      value: deliveryMethodText(quote.deliveryMethod),
    },
    {
      field: 'leadTimeComment',
      label: t('tender.quote.lead-time-comment'),
      value: quote.leadTimeComment ?? '',
    },
  ],
  supplierComment: {
    field: 'supplierComment',
    label: t('label.supplier-comment'),
    value: quote.supplierComment ?? '',
  },
});

// ── The actions ─────────────────────────────────────────────────────────────

const QUOTES_CHANGEABLE: readonly TenderStatus[] = [
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

/**
 * Change quote and Delete quote are shown to a user with the "change
 * suppliers' quotes" ability while changing quotes is available: from
 * Responses Received to Negotiation & Award (rules § editing by status).
 */
export const quoteActionsShown = (
  status: TenderStatus,
  canChangeQuotes: boolean
): boolean => canChangeQuotes && QUOTES_CHANGEABLE.includes(status);

/**
 * Delete quote, beside Change quote, except for a quote downloaded from
 * Health Supply Hub, which is changed but never deleted (hsh rules § what HSH
 * locks).
 */
export const showsDeleteQuote = (quote: { isFromHsh: boolean }): boolean =>
  !quote.isFromHsh;

/** Delete is enabled once a reason is given, and never while deleting. */
export const canDeleteQuote = (reason: string, deleting: boolean): boolean =>
  !deleting && reason.trim() !== '';

/** The delete's variables: the quote and the reason, trimmed. */
export const deleteQuoteVariables = (
  storeId: string,
  quoteId: string,
  reason: string
) => ({ storeId, input: { id: quoteId, reason: reason.trim() } });

export type DeleteOutcome =
  { kind: 'deleted' } | { kind: 'rejected'; message: string };

/** What the delete answered: deleted, or the server's reason it wasn't. */
export const deleteOutcome = (
  response: DeleteTenderQuoteResult['deleteTenderQuote']
): DeleteOutcome =>
  response.__typename === 'DeleteResponse'
    ? { kind: 'deleted' }
    : { kind: 'rejected', message: response.error.description };

// ── The changes ─────────────────────────────────────────────────────────────

type LogConnector = Extract<
  TenderQuoteChangesResult['activityLogs'],
  { __typename: 'ActivityLogConnector' }
>;
export type QuoteChangeLog = LogConnector['nodes'][number];

/** The quote's change entries from the read, or none. */
export const quoteChangeLogsFrom = (
  response: TenderQuoteChangesResult['activityLogs']
): QuoteChangeLog[] =>
  response.__typename === 'ActivityLogConnector' ? response.nodes : [];

/**
 * The details a change entry can show, by their key in the entry (kebab-case,
 * as every tender entry's are): the supplier's offer, as the Change quote
 * window changes it. The keys that name the quote (supplier, line, item) and
 * the change's own reason are not changes; nor is how the quote is judged,
 * which the Evaluate tab sets, though a change to the price can re-rank it.
 */
const CHANGE_FIELDS: Record<string, () => string> = {
  'supplier-reference': () => t('label.supplier-reference'),
  'offered-number-of-packs': () => t('tender.quote.offered-packs'),
  'offered-pack-size': () => t('tender.quote.offered-pack-size'),
  'price-per-pack': () => t('label.price-per-pack'),
  currency: () => t('label.currency'),
  manufacturer: () => t('label.manufacturer'),
  'brand-name': () => t('tender.quote.brand'),
  'country-of-origin': () => t('tender.quote.country-of-origin'),
  'shelf-life': () => t('tender.quote.shelf-life-or-expiry'),
  'manufacturer-lead-time-weeks': () =>
    t('tender.quote.manufacturer-lead-time'),
  'delivery-time-weeks': () => t('tender.quote.delivery-time'),
  'delivery-method': () => t('tender.quote.delivery-method'),
  'lead-time-comment': () => t('tender.quote.lead-time-comment'),
  'supplier-comment': () => t('label.supplier-comment'),
};

const parseObject = (value: string | null): Record<string, unknown> => {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

/** A logged value as the change line reads it. */
const changeValue = (key: string, value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number')
    return key.endsWith('-weeks') ? weeksText(value) : formatNumber(value);
  if (key === 'delivery-method' && typeof value === 'string')
    return value === 'SEA' || value === 'AIR' || value === 'ROAD'
      ? deliveryMethodText(value)
      : value;
  return String(value);
};

export type QuoteChange = {
  id: string;
  /** One line per changed detail: "Changed by _user_, _date and time_:
   * _field_ _old_ → _new_. Reason: _reason_". */
  lines: string[];
};

/**
 * Each change to the quote, newest first, from its log entries. An entry
 * holds the changed details' old and new values and the change's reason
 * (`change-reason`, kept in every entry's new values).
 */
export const quoteChanges = (logs: readonly QuoteChangeLog[]): QuoteChange[] =>
  [...logs]
    .sort((a, b) => b.datetime.localeCompare(a.datetime))
    .map(log => {
      const from = parseObject(log.from);
      const to = parseObject(log.to);
      const reason =
        typeof to['change-reason'] === 'string' ? to['change-reason'] : '';
      const lines = Object.keys(CHANGE_FIELDS)
        .filter(
          key =>
            key in to &&
            JSON.stringify(from[key] ?? null) !==
              JSON.stringify(to[key] ?? null)
        )
        .map(key =>
          t('tender.sourcing.change-entry', {
            user: log.user?.username ?? '',
            datetime: localisedDateTime(log.datetime),
            field: CHANGE_FIELDS[key]?.() ?? key,
            from: changeValue(key, from[key]),
            to: changeValue(key, to[key]),
            reason,
          })
        );
      return { id: log.id, lines };
    })
    .filter(change => change.lines.length > 0);
