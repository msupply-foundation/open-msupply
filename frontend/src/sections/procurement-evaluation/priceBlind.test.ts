import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import { formatCurrency } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  arriveAtLine,
  DEFAULT_PRICE_BLIND_METHODS,
  INITIAL_PRICE_BLIND,
  pricesShown,
  ratesWindowClosed,
  setShowPrices,
  showsPriceSwitch,
  showsRatesButton,
  startsPriceBlind,
  type PriceBlindState,
} from './priceBlind';
import {
  QUOTE_COLUMN,
  quoteColumnVisibility,
  quoteSort,
  showsLowest,
  type LineQuote,
} from './linePage';
import { linePriceDetails } from './evaluateLineCurrency';
import { rankCell } from './ranking';
import {
  lineTotal,
  showsPreferredDetails,
  type EvaluationLine,
  type EvaluationSummary,
} from './evaluateList';

// Price blind evaluation (spec/procurement/evaluation rules § price blind
// evaluation, ui-surface EV2 › line page states), from case EVL-03's briefs.

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

const HOME = 'USD';
const BOTH = DEFAULT_PRICE_BLIND_METHODS;
const RFT_ONLY = ['RFT'] as const;

/** Moves through a sequence of steps from where the tender opens. */
const run = (
  ...steps: ((s: PriceBlindState) => PriceBlindState)[]
): PriceBlindState => steps.reduce((s, step) => step(s), INITIAL_PRICE_BLIND);

const acceptable = {
  evaluationOutcome: 'ACCEPTABLE',
  isLowest: true,
} as Pick<LineQuote, 'evaluationOutcome' | 'isLowest'>;

describe('OMS-REG-PRCM-EVL-03.1 a competitive tender’s line page opens price blind when the preference lists its method', () => {
  it('opens an RFT blind with RFT listed', () => {
    expect(startsPriceBlind('COMPETITIVE', 'RFT', RFT_ONLY)).toBe(true);
    expect(pricesShown(INITIAL_PRICE_BLIND, true, true)).toBe(false);
  });
  it('opens blind for both methods by the preference’s default', () => {
    expect(startsPriceBlind('COMPETITIVE', 'RFQ', BOTH)).toBe(true);
    expect(startsPriceBlind('COMPETITIVE', 'RFT', BOTH)).toBe(true);
  });
  it('a direct-contracting tender never opens blind', () => {
    expect(startsPriceBlind('DIRECT_CONTRACTING', 'RFT', BOTH)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-03.2 it opens with prices, once the rates are confirmed, when the preference does not list its method', () => {
  it('opens an RFQ with prices when only RFT is listed', () => {
    const blind = startsPriceBlind('COMPETITIVE', 'RFQ', RFT_ONLY);
    expect(blind).toBe(false);
    expect(pricesShown(INITIAL_PRICE_BLIND, blind, true)).toBe(true);
  });
  it('not before the rates are confirmed', () => {
    expect(pricesShown(INITIAL_PRICE_BLIND, false, false)).toBe(false);
  });
  it('and shows them once the window it opens is confirmed', () => {
    const state = run(
      s => arriveAtLine(s, false, false),
      s => ratesWindowClosed(s, true)
    );
    expect(pricesShown(state, false, true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-03.4 price blind, no price, total, cost, adjustment, rank or lowest mark', () => {
  it('hides every price column', () => {
    const shown = quoteColumnVisibility(false);
    for (const id of [QUOTE_COLUMN.unitCost, QUOTE_COLUMN.total])
      expect(shown[id]).toBe(false);
  });
  it('shows no rank: Pref · Rank keeps its place, saying "After prices"', () => {
    expect(quoteColumnVisibility(false).rank).toBe(true);
    expect(
      rankCell(
        { quotes: [acceptable as LineQuote] },
        acceptable as LineQuote,
        false,
        'edit'
      )
    ).toBe('after-prices');
  });
  it('keeps the columns that show no price', () => {
    const shown = quoteColumnVisibility(false);
    expect(shown.supplier && shown.manufacturer && shown.quantity).toBe(true);
    expect(shown.packSize && shown.shelfLife && shown.deliveryTime).toBe(true);
    expect(shown.deliveryMethod && shown.supplierReference).toBe(true);
    expect(shown.supplierComment && shown.evaluatorComment).toBe(true);
    expect(shown.decision).toBe(true);
  });
  it('shows no lowest mark', () => {
    expect(showsLowest(acceptable as LineQuote, false)).toBe(false);
  });
  it('shows them all with prices', () => {
    const shown = quoteColumnVisibility(true);
    expect(Object.values(shown).every(Boolean)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-03.5 price blind, quotes in supplier-name order', () => {
  it('reads the quotes by supplier name', () => {
    expect(quoteSort(undefined, false)).toEqual({
      key: 'supplierName',
      desc: false,
    });
  });
  it('drops a sort by a price column, which can’t be sorted on', () => {
    expect(quoteSort({ key: 'unitCost', desc: false }, false)).toEqual({
      key: 'supplierName',
      desc: false,
    });
    expect(quoteSort({ key: 'rank' }, false).key).toBe('supplierName');
  });
});

describe('OMS-REG-PRCM-EVL-03.11 price blind, a quote in the details panel shows no price', () => {
  const quote = {
    pricePerPack: 10,
    currencyCode: 'EUR',
    unitCost: 1.1,
    totalInStoreCurrency: 550,
  } as LineQuote;
  it('lists no price, unit cost or total', () => {
    expect(linePriceDetails(quote, false, HOME)).toEqual([]);
  });
  it('lists them with prices', () => {
    expect(linePriceDetails(quote, true, HOME).map(d => d.label)).toEqual([
      'Price per pack',
      'Unit cost',
      'Total',
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-03.6 showing prices before the rates are confirmed opens the Exchange rates window', () => {
  it('opens the window instead of showing prices', () => {
    const state = setShowPrices(INITIAL_PRICE_BLIND, true, false);
    expect(state.awaitingRates).toBe(true);
    expect(pricesShown(state, true, false)).toBe(false);
  });
  it('shows them at once when the rates are confirmed', () => {
    const state = setShowPrices(INITIAL_PRICE_BLIND, true, true);
    expect(state.awaitingRates).toBe(false);
    expect(pricesShown(state, true, true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-03.7 leaving the window without confirming keeps the quotes price blind', () => {
  it('closes the window with the switch off', () => {
    const state = run(
      s => setShowPrices(s, true, false),
      s => ratesWindowClosed(s, false)
    );
    expect(state.awaitingRates).toBe(false);
    expect(pricesShown(state, true, false)).toBe(false);
  });
  it('confirming shows the prices', () => {
    const state = run(
      s => setShowPrices(s, true, false),
      s => ratesWindowClosed(s, true)
    );
    expect(pricesShown(state, true, true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-03.8 prices shown on one line stay shown on the next', () => {
  it('keeps prices shown on the next line of a blind tender', () => {
    const state = run(
      s => setShowPrices(s, true, true),
      s => arriveAtLine(s, true, true)
    );
    expect(pricesShown(state, true, true)).toBe(true);
  });
  it('keeps prices hidden on the next line once hidden', () => {
    const state = run(
      s => setShowPrices(s, false, true),
      s => arriveAtLine(s, false, true)
    );
    expect(pricesShown(state, false, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-03.12 a user with only "view tenders" can show prices', () => {
  it('offers the switch on a competitive tender, with no ability of its own', () => {
    expect(showsPriceSwitch('COMPETITIVE')).toBe(true);
  });
  it('shows prices with the rates confirmed', () => {
    expect(
      pricesShown(setShowPrices(INITIAL_PRICE_BLIND, true, true), true, true)
    ).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-03.13 a line that starts with prices opens the Exchange rates window while the rates aren’t confirmed', () => {
  it('opens the window as the line opens', () => {
    expect(arriveAtLine(INITIAL_PRICE_BLIND, false, false).awaitingRates).toBe(
      true
    );
  });
  it('a direct-contracting line does too', () => {
    const blind = startsPriceBlind('DIRECT_CONTRACTING', null, BOTH);
    expect(arriveAtLine(INITIAL_PRICE_BLIND, blind, false).awaitingRates).toBe(
      true
    );
  });
  it('does not open it with the rates confirmed, or on a blind line', () => {
    expect(arriveAtLine(INITIAL_PRICE_BLIND, false, true).awaitingRates).toBe(
      false
    );
    expect(arriveAtLine(INITIAL_PRICE_BLIND, true, false).awaitingRates).toBe(
      false
    );
  });
});

describe('OMS-REG-PRCM-EVL-03.14 leaving that window shows the line without prices, and Show prices opens it again', () => {
  const left = run(
    s => arriveAtLine(s, false, false),
    s => ratesWindowClosed(s, false)
  );
  it('shows the line without prices', () => {
    expect(left.awaitingRates).toBe(false);
    expect(pricesShown(left, false, false)).toBe(false);
  });
  it('Show prices opens the window again', () => {
    expect(setShowPrices(left, true, false).awaitingRates).toBe(true);
  });
  it('on a direct-contracting tender, Exchange rates opens it, shown while the rates aren’t confirmed', () => {
    expect(showsPriceSwitch('DIRECT_CONTRACTING')).toBe(false);
    expect(showsRatesButton('DIRECT_CONTRACTING', false)).toBe(true);
    expect(showsRatesButton('DIRECT_CONTRACTING', true)).toBe(false);
    expect(showsRatesButton('COMPETITIVE', false)).toBe(false);
  });
});

// The list of lines (EV1) while the line pages are price blind.
const preferredLine = {
  quoteCount: 2,
  preferredQuoteState: 'PREFERRED',
  preferredQuote: {
    id: 'q1',
    supplierName: 'Aspen',
    currencyCode: 'EUR',
    totalInQuoteCurrency: 500,
    totalInStoreCurrency: 550,
  },
} as EvaluationLine;
const summary = { linesWithPreferredQuote: 1 } as EvaluationSummary;

describe('OMS-REG-PRCM-EVL-03.9 a line with a preferred quote shows its total in the list while price blind', () => {
  it('shows the Total column, which no price-blind state hides', () => {
    expect(showsPreferredDetails(summary)).toBe(true);
    expect(lineTotal(preferredLine, true, HOME)).toBe(
      formatCurrency(550, HOME)
    );
  });
});

describe('OMS-REG-PRCM-EVL-03.10 until the rates are confirmed, that total is in the currency quoted', () => {
  it('shows the total as quoted', () => {
    expect(lineTotal(preferredLine, false, HOME)).toBe(
      formatCurrency(500, 'EUR')
    );
  });
});
