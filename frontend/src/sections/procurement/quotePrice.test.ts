import { describe, expect, it } from 'vitest';
import type { SupplierQuoteNode } from '@/sections/names/detail/supplierQuotes';
import { supplierQuoteRows } from '@/sections/names/detail/supplierQuotes';
import { linePriceDetails } from '@/sections/procurement-evaluation/evaluateLineCurrency';
import type { LineQuote } from '@/sections/procurement-evaluation/linePage';
import { quotedAmount } from '@/sections/procurement-evaluation/quotedAmount';
import {
  quoteSections,
  type QuoteDetail,
} from '@/sections/procurement-sourcing/quoteDetails';
import { isForeignCurrency, quotedPriceText } from './quotePrice';

// A quote's price per pack reads one way wherever quotes are listed: the
// Evaluate line page (evaluation ui-surface EV2), the quote window (sourcing
// ui-surface SR4) and the supplier's Quotes tab (names ui-surface S4). AUD
// and USD both read "$", so a price in a currency other than the store's
// carries its code; one in the store's own currency doesn't.

const HOME = 'NZD';

describe('the price per pack shows the currency code only when it is not the store’s', () => {
  it('puts the code beside a price in another currency', () => {
    expect(
      quotedPriceText({ pricePerPack: 2.5, currencyCode: 'AUD' }, HOME)
    ).toBe(`${quotedAmount(2.5, 'AUD', 6)} AUD`);
  });

  it("leaves a price in the store's own currency without it", () => {
    expect(
      quotedPriceText({ pricePerPack: 2.5, currencyCode: 'NZD' }, HOME)
    ).toBe(quotedAmount(2.5, 'NZD', 6));
  });

  it('keeps the places the price was quoted to', () => {
    expect(
      quotedPriceText({ pricePerPack: 0.0045, currencyCode: 'NZD' }, HOME)
    ).toBe(quotedAmount(0.0045, 'NZD', 6));
    expect(quotedAmount(0.0045, 'NZD', 6)).toContain('0.0045');
  });

  it('compares codes whatever their case, and treats a missing code as none', () => {
    expect(isForeignCurrency('nzd', 'NZD')).toBe(false);
    expect(isForeignCurrency('', 'NZD')).toBe(false);
    expect(isForeignCurrency('USD', 'NZD')).toBe(true);
  });
});

// The three screens' own builders, each given the same quote: they read the
// price the same way.
const priceOnEachScreen = (pricePerPack: number, currencyCode: string) => {
  const evaluate = linePriceDetails(
    {
      pricePerPack,
      currencyCode,
      unitCost: 0.25,
      totalInStoreCurrency: 250,
    } as LineQuote,
    true,
    HOME
  )[0]?.value;
  const window = quoteSections(
    { pricePerPack, currencyCode } as unknown as QuoteDetail,
    HOME
  ).offer[2]?.value;
  const quotesTab = supplierQuoteRows(
    [
      {
        tenderId: 't1',
        tenderNumber: 7,
        tenderDescription: null,
        tenderStatus: 'EVALUATION',
        dateResponded: null,
        quote: {
          id: 'q1',
          lineNumber: 1,
          itemCode: 'AMX500',
          itemName: 'Amoxicillin 500mg',
          offeredPackSize: 100,
          offeredNumberOfPacks: 40,
          pricePerPack,
          currencyCode,
          manufacturerName: 'Acme',
          evaluationOutcome: 'NOT_EVALUATED',
          isPreferred: false,
        },
      } satisfies SupplierQuoteNode,
    ],
    HOME
  )[0]?.pricePerPack;
  return { evaluate, window, quotesTab };
};

describe('OMS-REG-PRCM-EVL-08.7 / OMS-REG-PRCM-SRC-11.1 the Evaluate line page, the quote window and the Quotes tab read a price alike', () => {
  it.each([
    ['AUD', 2.2],
    ['USD', 2.2],
    ['NZD', 2.2],
    ['USD', 0.125],
  ])('%s %s', (code, price) => {
    const expected = quotedPriceText(
      { pricePerPack: price, currencyCode: code },
      HOME
    );
    expect(priceOnEachScreen(price, code)).toEqual({
      evaluate: expected,
      window: expected,
      quotesTab: expected,
    });
  });

  it('tells an AUD and a USD quote apart on every screen', () => {
    const aud = priceOnEachScreen(2.2, 'AUD');
    const usd = priceOnEachScreen(2.2, 'USD');
    expect(aud.quotesTab).not.toBe(usd.quotesTab);
    expect(aud.window).not.toBe(usd.window);
    expect(aud.evaluate).not.toBe(usd.evaluate);
  });
});
