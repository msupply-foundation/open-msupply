import { t } from '@/intl';
import type { QuoteDetail } from './quoteDetails';
import type {
  UpdateTenderQuoteResult,
  UpdateTenderQuoteVariables,
} from './tenderSuppliers.generated';

// The Change quote window (spec/procurement/sourcing ui-surface SR5, rules §
// a quote's details, § changing a supplier's quotes): the draft of the
// supplier's offer, checked as the server checks it, the change sent as only
// the details that changed with the reason, and a rejection put back at its
// field.

/** What the window edits: the supplier's offer, as the user is typing it. A
 * number the user has cleared is undefined. */
export type QuoteDraft = {
  supplierReference: string;
  offeredNumberOfPacks: number | undefined;
  offeredPackSize: number | undefined;
  pricePerPack: number | undefined;
  currencyId: string;
  manufacturer: string;
  brandName: string;
  countryOfOrigin: string;
  shelfLife: string;
  manufacturerLeadTimeWeeks: number | undefined;
  deliveryTimeWeeks: number | undefined;
  deliveryMethod: QuoteDetail['deliveryMethod'];
  leadTimeComment: string;
  supplierComment: string;
};

export type QuoteField = keyof QuoteDraft;

/** The draft a quote opens with: its details as they are. */
export const quoteDraft = (quote: QuoteDetail): QuoteDraft => ({
  supplierReference: quote.supplierReference ?? '',
  offeredNumberOfPacks: quote.offeredNumberOfPacks,
  offeredPackSize: quote.offeredPackSize,
  pricePerPack: quote.pricePerPack,
  currencyId: quote.currencyId,
  manufacturer: quote.manufacturer,
  brandName: quote.brandName ?? '',
  countryOfOrigin: quote.countryOfOrigin ?? '',
  shelfLife: quote.shelfLife,
  manufacturerLeadTimeWeeks: quote.manufacturerLeadTimeWeeks,
  deliveryTimeWeeks: quote.deliveryTimeWeeks,
  deliveryMethod: quote.deliveryMethod,
  leadTimeComment: quote.leadTimeComment ?? '',
  supplierComment: quote.supplierComment ?? '',
});

/**
 * The places the price per pack takes. A loaded quote keeps its price as the
 * supplier gave it (server tender_quote load), and the quote window shows it
 * to 6 places, so the window opens a price such as 0.0045 as it is, and it
 * can be corrected at that precision.
 */
export const PRICE_DECIMAL_PLACES = 6;

// ── Checking the draft ──────────────────────────────────────────────────────

const MORE_THAN_ZERO = [
  'offeredNumberOfPacks',
  'offeredPackSize',
  'pricePerPack',
] as const;
const REQUIRED_TEXT = ['manufacturer', 'shelfLife'] as const;
const WHOLE_WEEKS = ['manufacturerLeadTimeWeeks', 'deliveryTimeWeeks'] as const;

export type QuoteFieldErrors = Partial<Record<QuoteField, string>>;

/**
 * Each detail outside its rule, at its field, as the server would reject it
 * (rules § a quote's details): the packs, pack size and price more than 0;
 * the manufacturer and shelf life given; the weeks whole, 0 or more.
 */
export const quoteFieldErrors = (draft: QuoteDraft): QuoteFieldErrors => {
  const errors: QuoteFieldErrors = {};
  for (const field of MORE_THAN_ZERO) {
    const value = draft[field];
    if (value === undefined) errors[field] = t('error.field-required');
    else if (!(value > 0)) errors[field] = t('tender.quote.more-than-zero');
  }
  for (const field of REQUIRED_TEXT)
    if (draft[field].trim() === '') errors[field] = t('error.field-required');
  for (const field of WHOLE_WEEKS) {
    const value = draft[field];
    if (value === undefined) errors[field] = t('error.field-required');
    else if (!Number.isInteger(value) || value < 0)
      errors[field] = t('tender.quote.zero-or-more');
  }
  if (draft.currencyId === '') errors.currencyId = t('error.field-required');
  return errors;
};

// ── The change ──────────────────────────────────────────────────────────────

type UpdateInput = UpdateTenderQuoteVariables['input'];

const text = (value: string): string => value.trim();
/** Optional text: blank is no text. */
const optional = (value: string): string | null => text(value) || null;

/**
 * The change as the server takes it: the quote, the reason, and only the
 * details that differ from the quote's, optional text as a nullable update
 * (blank clears it). Undefined when nothing has changed.
 */
export const quoteChange = (
  quote: QuoteDetail,
  draft: QuoteDraft,
  reason: string
): UpdateInput | undefined => {
  const input: UpdateInput = { id: quote.id, reason: reason.trim() };
  let changed = false;
  const set = <K extends keyof UpdateInput>(key: K, value: UpdateInput[K]) => {
    input[key] = value;
    changed = true;
  };
  const nullable = (
    key:
      | 'supplierReference'
      | 'brandName'
      | 'countryOfOrigin'
      | 'leadTimeComment'
      | 'supplierComment',
    was: string | null
  ) => {
    const now = optional(draft[key]);
    if (now !== (was ?? null)) set(key, { value: now });
  };
  const number = (
    key:
      | 'offeredNumberOfPacks'
      | 'offeredPackSize'
      | 'pricePerPack'
      | 'manufacturerLeadTimeWeeks'
      | 'deliveryTimeWeeks'
  ) => {
    const now = draft[key];
    if (now !== undefined && now !== quote[key]) set(key, now);
  };

  nullable('supplierReference', quote.supplierReference);
  number('offeredNumberOfPacks');
  number('offeredPackSize');
  number('pricePerPack');
  if (draft.currencyId !== quote.currencyId)
    set('currencyId', draft.currencyId);
  if (text(draft.manufacturer) !== quote.manufacturer)
    set('manufacturer', text(draft.manufacturer));
  nullable('brandName', quote.brandName);
  nullable('countryOfOrigin', quote.countryOfOrigin);
  if (text(draft.shelfLife) !== quote.shelfLife)
    set('shelfLife', text(draft.shelfLife));
  number('manufacturerLeadTimeWeeks');
  number('deliveryTimeWeeks');
  if (draft.deliveryMethod !== quote.deliveryMethod)
    set('deliveryMethod', draft.deliveryMethod);
  nullable('leadTimeComment', quote.leadTimeComment);
  nullable('supplierComment', quote.supplierComment);
  return changed ? input : undefined;
};

/**
 * Save is enabled once a detail has changed and a reason is given, while
 * every detail is within its rule and nothing is being saved.
 */
export const canSaveQuote = (
  quote: QuoteDetail,
  draft: QuoteDraft,
  reason: string,
  saving: boolean
): boolean =>
  !saving &&
  reason.trim() !== '' &&
  Object.keys(quoteFieldErrors(draft)).length === 0 &&
  quoteChange(quote, draft, reason) !== undefined;

// ── The answer ──────────────────────────────────────────────────────────────

type DetailField = Extract<
  Extract<
    UpdateTenderQuoteResult['updateTenderQuote'],
    { __typename: 'UpdateTenderQuoteError' }
  >['error'],
  { field: string }
>['field'];

/** The draft field a rejected detail is shown at. */
const DETAIL_FIELD: Record<DetailField, QuoteField> = {
  OFFERED_NUMBER_OF_PACKS: 'offeredNumberOfPacks',
  OFFERED_PACK_SIZE: 'offeredPackSize',
  PRICE_PER_PACK: 'pricePerPack',
  SHELF_LIFE: 'shelfLife',
  MANUFACTURER: 'manufacturer',
  MANUFACTURER_LEAD_TIME_WEEKS: 'manufacturerLeadTimeWeeks',
  DELIVERY_TIME_WEEKS: 'deliveryTimeWeeks',
};

export type SaveOutcome =
  | { kind: 'saved'; quote: QuoteDetail }
  /** A detail the server rejected, shown at its field. */
  | { kind: 'field'; field: QuoteField; message: string }
  /** The reason the server says is missing, shown at the reason. */
  | { kind: 'reason'; message: string }
  /** Anything else the server says, above the fields. */
  | { kind: 'rejected'; message: string };

/**
 * What the save answered. A rejected detail is put back at its field, so the
 * window stays open with what the user typed.
 */
export const saveOutcome = (
  response: UpdateTenderQuoteResult['updateTenderQuote']
): SaveOutcome => {
  if (response.__typename === 'TenderQuoteNode')
    return { kind: 'saved', quote: response };
  const error = response.error;
  switch (error.__typename) {
    case 'TenderQuoteDetailNotMoreThanZero':
      return {
        kind: 'field',
        field: DETAIL_FIELD[error.field],
        message: t('tender.quote.more-than-zero'),
      };
    case 'TenderQuoteDetailRequired':
      return {
        kind: 'field',
        field: DETAIL_FIELD[error.field],
        message: t('error.field-required'),
      };
    case 'TenderQuoteWeeksNegative':
      return {
        kind: 'field',
        field: DETAIL_FIELD[error.field],
        message: t('tender.quote.zero-or-more'),
      };
    case 'TenderQuoteCurrencyNotFound':
      return {
        kind: 'field',
        field: 'currencyId',
        message: error.description,
      };
    case 'TenderQuoteChangeReasonRequired':
      return { kind: 'reason', message: t('error.field-required') };
    default:
      // A finalised tender, a quote no longer there and the like: the
      // server's own words.
      return { kind: 'rejected', message: response.error.description };
  }
};
