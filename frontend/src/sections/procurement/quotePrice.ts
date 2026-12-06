import { quotedAmount } from '@/sections/procurement-evaluation/quotedAmount';

// A quote's price per pack as every screen that lists quotes reads it: the
// Evaluate line page (evaluation ui-surface EV2), the quote window (sourcing
// ui-surface SR4) and the supplier's Quotes tab (names ui-surface S4). A
// currency's narrow symbol doesn't tell one dollar from another, so a price
// quoted in a currency other than the store's carries the currency's code
// beside it ("$2.50 AUD"); a price in the store's own currency reads without
// it.

/** Whether a quote's currency is other than the store's. A quote with no
 *  currency code has nothing to tell apart. */
export const isForeignCurrency = (code: string, home: string): boolean =>
  code !== '' && code.toUpperCase() !== home.toUpperCase();

/** The price per pack in the currency quoted, to as many places as it was
 *  quoted (up to 6), with the currency's code when that isn't the store's. */
export const quotedPriceText = (
  quote: { pricePerPack: number; currencyCode: string },
  home: string
): string => {
  const amount = quotedAmount(quote.pricePerPack, quote.currencyCode, 6);
  return isForeignCurrency(quote.currencyCode, home)
    ? `${amount} ${quote.currencyCode}`
    : amount;
};
