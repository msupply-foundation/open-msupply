import { formatCurrency } from '../../intl/currency';

// A shipment side panel's Foreign currency › Total, on both shipment
// verticals (inbound and outbound ui-surface § Foreign currency): a dash while
// the shipment is in the home currency (or has none), its foreign total
// otherwise. The currency decides, not the server's total: with no foreign
// price on any line that total is null on SQLite but 0 on Postgres, whatever
// the currency.
export const foreignCurrencyTotal = (
  total: number | null | undefined,
  currency: { isHomeCurrency: boolean } | null | undefined
): number | undefined =>
  !currency || currency.isHomeCurrency ? undefined : (total ?? 0);

/** The total as shown: an em dash when there is none to show (0 is a total). */
export const formatForeignTotal = (
  total: number | undefined,
  currencyCode: string | undefined
): string => (total === undefined ? '—' : formatCurrency(total, currencyCode));
