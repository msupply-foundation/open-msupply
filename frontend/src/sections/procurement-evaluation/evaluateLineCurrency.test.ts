import { describe, expect, it, vi } from 'vitest';
import {
  isForeignCurrency,
  linePriceDetails,
  quotedPricePerPackText,
  quotedPriceText,
} from './evaluateLineCurrency';
import type { LineQuote } from './linePage';
import { quotedAmount } from './quotedAmount';

// The Evaluate line page's prices in the currency quoted (evaluation
// ui-surface EV2; the C2 Q6 decision): AUD and USD both read "$", so a price
// quoted in a currency other than the store's carries its code beside it.

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
}));

// Only what the price helpers read.
const quote = (currencyCode: string, pricePerPack = 2.5) =>
  ({
    pricePerPack,
    currencyCode,
    unitCost: 0.25,
    totalInStoreCurrency: 250,
  }) as LineQuote;

describe('a price quoted in a foreign currency shows its currency code', () => {
  it('puts the code beside a price in another currency', () => {
    expect(quotedPriceText(quote('AUD'), 'NZD')).toBe(
      `${quotedAmount(2.5, 'AUD', 6)} AUD`
    );
  });

  it("leaves a price in the store's own currency as it was", () => {
    expect(quotedPriceText(quote('NZD'), 'NZD')).toBe(
      quotedAmount(2.5, 'NZD', 6)
    );
  });

  it('tells AUD and USD apart where their symbols are the same', () => {
    expect(quotedPriceText(quote('AUD'), 'NZD')).not.toBe(
      quotedPriceText(quote('USD'), 'NZD')
    );
  });

  it('compares codes whatever their case, and treats a missing code as none', () => {
    expect(isForeignCurrency('nzd', 'NZD')).toBe(false);
    expect(isForeignCurrency('', 'NZD')).toBe(false);
    expect(isForeignCurrency('USD', 'NZD')).toBe(true);
  });

  it('shows the code under the unit cost in the quotes table', () => {
    expect(quotedPricePerPackText(quote('USD'), 'NZD')).toBe(
      `tender.evaluation.amount-per-pack(${quotedAmount(2.5, 'USD', 6)} USD)`
    );
  });

  it('shows the code on the price in the details panel, not on the store-currency figures', () => {
    const details = linePriceDetails(quote('USD'), true, 'NZD');
    expect(details.map(detail => detail.label)).toEqual([
      'label.price-per-pack',
      'tender.evaluation.unit-cost',
      'label.total',
    ]);
    expect(details[0]?.value).toBe(`${quotedAmount(2.5, 'USD', 6)} USD`);
    expect(details[1]?.value).not.toContain('USD');
    expect(details[2]?.value).not.toContain('USD');
  });

  it('shows no prices price blind', () => {
    expect(linePriceDetails(quote('USD'), false, 'NZD')).toEqual([]);
  });
});
