import { formatNumber, localisedDateTime, t, type LocaleKey } from '@/intl';
import type {
  TenderExchangeRatesFragment,
  UpdateTenderExchangeRatesVariables,
} from './evaluation.generated';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';

/*
 * The Exchange rates window (spec/procurement/evaluation ui-surface EV3,
 * rules § exchange rates): the order of the rates, the draft a user edits,
 * Use current mSupply rates, Invert changed rates, the checks before Confirm
 * rates and what it sends. Plain functions over the draft rows; the window
 * writes each row's patch into its store by path.
 */

export type ExchangeRate = TenderExchangeRatesFragment['nodes'][number];

/** A rate while the window edits it. `dateSet` is whether the user chose the
 *  date: until they do, a changed rate's date is today. */
export type DraftRate = {
  currencyId: string;
  rate: number | undefined;
  rateDate: string | null;
  dateSet: boolean;
};

export type RatesInput = UpdateTenderExchangeRatesVariables['input'];

/** Those with quotes first, most quotes first, then the rest A to Z. */
export const orderRates = (rates: readonly ExchangeRate[]): ExchangeRate[] =>
  [...rates].sort(
    (a, b) =>
      b.quoteCount - a.quoteCount ||
      a.currency.code.localeCompare(b.currency.code)
  );

/** A currency with no quotes is listed muted. */
export const rateMuted = (rate: ExchangeRate): boolean => rate.quoteCount === 0;

/** At least four decimal places and at most six. */
export const RATE_MIN_DECIMALS = 4;
export const RATE_MAX_DECIMALS = 6;

export const rateText = (rate: number): string =>
  formatNumber(rate, {
    minimumFractionDigits: RATE_MIN_DECIMALS,
    maximumFractionDigits: RATE_MAX_DECIMALS,
  });

/** "Last confirmed …", or "Not confirmed yet. …". */
export const confirmedText = (confirmedDatetime: string | null): string =>
  confirmedDatetime
    ? t('tender.evaluation.rates-last-confirmed', {
        datetime: localisedDateTime(confirmedDatetime),
      })
    : t('tender.evaluation.rates-not-confirmed');

/** Edit rates: one draft row per rate, as the tender holds it. */
export const startDraft = (rates: readonly ExchangeRate[]): DraftRate[] =>
  rates.map(rate => ({
    currencyId: rate.currencyId,
    rate: rate.rate,
    rateDate: rate.rateDate,
    dateSet: false,
  }));

/**
 * Typing a rate. Until the user sets the date, a changed rate's date is today,
 * and a rate typed back to the tender's own takes back its own date.
 */
export const rateEdit = (
  row: DraftRate,
  rate: number | undefined,
  original: ExchangeRate,
  today: string
): Partial<DraftRate> => {
  if (row.dateSet) return { rate };
  return {
    rate,
    rateDate: rate === original.rate ? original.rateDate : today,
  };
};

/** Choosing a date: it stays when the rate changes again. */
export const dateEdit = (rateDate: string | null): Partial<DraftRate> => ({
  rateDate,
  dateSet: true,
});

/** Use current mSupply rates: every rate and date from open mSupply's
 *  currencies, today for a currency with no date. */
export const currentRatesPatch = (
  original: ExchangeRate,
  today: string
): Partial<DraftRate> => ({
  rate: original.currency.rate,
  rateDate: original.currency.dateUpdated ?? today,
  dateSet: false,
});

/** Whether the window changed this rate. */
export const rateChanged = (row: DraftRate, original: ExchangeRate): boolean =>
  row.rate !== original.rate;

/**
 * Invert changed rates: each rate changed in the window becomes 1 ÷ itself,
 * at full precision, dated today. Undefined for a row it leaves alone (an
 * unchanged rate, or one that isn't a number above 0).
 */
export const invertPatch = (
  row: DraftRate,
  original: ExchangeRate,
  today: string
): Partial<DraftRate> | undefined => {
  if (!rateChanged(row, original) || row.rate === undefined || row.rate <= 0)
    return undefined;
  return { rate: 1 / row.rate, rateDate: today };
};

/** "Must be more than 0" at a rate that isn't. */
export const rateError = (row: DraftRate): string | undefined =>
  row.rate === undefined || row.rate <= 0
    ? t('tender.evaluation.rate-must-be-positive')
    : undefined;

/**
 * "Cannot be in the future" at a date after today, "Required" at none. Only a
 * date the window changed is checked against today, as the server does: the
 * tender can hold a date ahead of this user's today (a currency dated by the
 * UTC day, a user further east), and leaving it alone must stay possible.
 * Calendar dates compare as strings.
 */
export const dateError = (
  row: DraftRate,
  original: ExchangeRate,
  today: string
): string | undefined => {
  if (!row.rateDate) return t('messages.required-field');
  return row.rateDate !== original.rateDate && row.rateDate > today
    ? t('tender.date-in-future')
    : undefined;
};

/** Confirm rates is disabled while a value is out of range. */
export const canConfirm = (
  rows: readonly DraftRate[],
  originals: readonly ExchangeRate[],
  today: string
): boolean =>
  rows.every(row => {
    const original = originals.find(o => o.currencyId === row.currencyId);
    return !rateError(row) && (!original || !dateError(row, original, today));
  });

/**
 * What Confirm rates sends: each rate whose rate or date changed. With none
 * changed it sends none, and the server still confirms the rates. Each
 * currency is the tender's own and listed once, as the server requires.
 */
export const ratesInput = (
  tenderId: string,
  rows: readonly DraftRate[],
  originals: readonly ExchangeRate[]
): RatesInput => ({
  tenderId,
  rates: rows.flatMap(row => {
    const original = originals.find(o => o.currencyId === row.currencyId);
    if (!original || row.rate === undefined || !row.rateDate) return [];
    if (row.rate === original.rate && row.rateDate === original.rateDate)
      return [];
    return [
      { currencyId: row.currencyId, rate: row.rate, rateDate: row.rateDate },
    ];
  }),
});

/**
 * Confirm rates' variables. The offset is the browser's, in whole hours: the
 * server counts "today" in it when it checks a changed rate's date.
 */
export const confirmRatesVariables = (
  storeId: string,
  input: RatesInput,
  now: Date = new Date()
): UpdateTenderExchangeRatesVariables => ({
  storeId,
  input,
  timezoneOffset: browserTimezoneOffsetHours(now),
});

/** A rejection as the server sends it. The generated union lists only the
 *  errors the operation selects fields of; the tender's own rejections (not
 *  yet at Responses Received, no rates, finalised) arrive too. */
export type RatesRejection = {
  __typename: string;
  description: string;
  currencyId?: string;
};

/** The tender's own rejections, in the user's language; any other falls back
 *  to the server's description. */
const REJECTION_KEY: Record<string, LocaleKey | undefined> = {
  TenderIsFinalised: 'messages.tender-finalised-notice',
  TenderHasNotReachedResponsesReceived:
    'tender.evaluation.exchange-rates-before-quotes',
  TenderHasNoExchangeRates: 'tender.evaluation.no-exchange-rates',
};

/**
 * A rejection from the server, for the window to show: at the rate's field
 * when it names a currency, else as a message over the rates.
 */
export const rejection = (
  error: RatesRejection
): { currencyId?: string; field?: 'rate' | 'date'; message: string } => {
  if (error.__typename === 'ExchangeRateNotPositive')
    return {
      currencyId: error.currencyId,
      field: 'rate',
      message: t('tender.evaluation.rate-must-be-positive'),
    };
  if (error.__typename === 'ExchangeRateDateAfterToday')
    return {
      currencyId: error.currencyId,
      field: 'date',
      message: t('tender.date-in-future'),
    };
  const key = REJECTION_KEY[error.__typename];
  return { message: key ? t(key) : error.description };
};
