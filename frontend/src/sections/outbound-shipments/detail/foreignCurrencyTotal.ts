import { formatCurrency } from '../../../intl/currency';

// The side panel's Foreign currency › Total (ui-surface § Foreign currency,
// OMS-REG-DIST-02.32): a dash while the shipment is in the home currency. The
// server's total can't say that on its own: with no foreign price on any line it
// is null on SQLite but 0 on Postgres.
export const foreignCurrencyTotal = (
  total: number | null | undefined,
  currency: { isHomeCurrency: boolean } | null | undefined
): number | undefined =>
  total == null || currency?.isHomeCurrency ? undefined : total;

/** The total as shown: an em dash when there is none to show (0 is a total). */
export const formatForeignTotal = (
  total: number | undefined,
  currencyCode: string | undefined
): string => (total === undefined ? '—' : formatCurrency(total, currencyCode));
