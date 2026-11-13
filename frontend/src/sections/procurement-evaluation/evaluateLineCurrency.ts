import { t } from '@/intl';
import {
  totalText,
  unitCostText,
  type LineQuote,
  type PriceDetail,
} from './linePage';
import { quotedAmount } from './quotedAmount';

// The Evaluate line page's prices in the currency quoted (evaluation
// ui-surface EV2): a currency's narrow symbol doesn't tell one dollar from
// another, so a price quoted in a currency other than the store's carries the
// currency's code beside it ("$2.50 AUD"). A price in the store's own
// currency reads as it always has.

/** Whether a quote's currency is other than the store's. */
export const isForeignCurrency = (code: string, home: string): boolean =>
  code !== '' && code.toUpperCase() !== home.toUpperCase();

/** The price per pack in the currency quoted, with the currency's code when
 *  that isn't the store's. */
export const quotedPriceText = (quote: LineQuote, home: string): string => {
  const amount = quotedAmount(quote.pricePerPack, quote.currencyCode, 6);
  return isForeignCurrency(quote.currencyCode, home)
    ? `${amount} ${quote.currencyCode}`
    : amount;
};

/** The quotes table's price per pack under the unit cost: "amount / pack". */
export const quotedPricePerPackText = (
  quote: LineQuote,
  home: string
): string =>
  t('tender.evaluation.amount-per-pack', {
    amount: quotedPriceText(quote, home),
  });

/** A quote's prices in the details panel: price per pack in the currency
 *  quoted, unit cost and total in the store's; none price blind. */
export const linePriceDetails = (
  quote: LineQuote,
  showPrices: boolean,
  home: string
): PriceDetail[] =>
  showPrices
    ? [
        {
          label: t('label.price-per-pack'),
          value: quotedPriceText(quote, home),
        },
        {
          label: t('tender.evaluation.unit-cost'),
          value: unitCostText(quote, home),
        },
        { label: t('label.total'), value: totalText(quote, home) },
      ]
    : [];
