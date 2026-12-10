import { formatCurrency, formatNumber } from '@/intl';

/** A code Intl can format money in: three letters (ISO 4217's shape). */
const CURRENCY_CODE = /^[A-Za-z]{3}$/;

/**
 * An amount in the currency a quote was made in, as money in that currency.
 * Some sites' currencies have no code (an empty code synced from their
 * records), which Intl can't format money in: it throws. Such an amount shows
 * as a plain number, to two decimals or as far as the figure needs up to
 * `maxDecimals`, with no symbol, rather than taking the page down.
 */
export const quotedAmount = (
  value: number,
  code: string,
  maxDecimals?: number
): string =>
  CURRENCY_CODE.test(code)
    ? formatCurrency(value, code, maxDecimals)
    : formatNumber(value, {
        minimumFractionDigits: 2,
        maximumFractionDigits: Math.max(2, maxDecimals ?? 2),
      });
