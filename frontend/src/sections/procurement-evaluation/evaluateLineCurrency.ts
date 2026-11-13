import { t } from '@/intl';
import { quotedPriceText } from '@/sections/procurement/quotePrice';
import {
  totalText,
  unitCostText,
  type LineQuote,
  type PriceDetail,
} from './linePage';

// The Evaluate line page's prices in the currency quoted (evaluation
// ui-surface EV2): the price per pack reads as it does wherever quotes are
// listed (quotePrice.ts), with the currency's code only when it isn't the
// store's; the unit cost and total are in the store's currency.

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
