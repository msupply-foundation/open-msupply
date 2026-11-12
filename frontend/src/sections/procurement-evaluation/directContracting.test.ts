import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  acceptablePlace,
  linesWithAcceptableQuote,
  showsPreferredColumns,
  summaryAcceptableLines,
} from './directContracting';
import {
  effectiveView,
  linesFilter,
  summaryText,
  viewOptions,
  type EvaluationSummary,
} from './evaluateList';
import {
  decisionOptions,
  decisionSelectOptions,
  rejectionText,
} from './judging';
import { quoteColumnVisibility, type LineQuote } from './linePage';
import { rankCell, rankChange, rankOptions } from './ranking';
import { adjustmentChange, adjustmentEditable } from './adjustment';
import {
  arriveAtLine,
  INITIAL_PRICE_BLIND,
  pricesShown,
  ratesWindowClosed,
  showsPriceSwitch,
  showsRatesButton,
  startsPriceBlind,
} from './priceBlind';

// Direct contracting on the Evaluate tab (spec/procurement/evaluation), from
// the behaviours' briefs: case EVL-09 and the core's 04.5–04.7 (what a
// direct-contracting quote can be marked). EVL-09.4, the Evaluation Report,
// is a report's and not built here.

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

const DC = 'DIRECT_CONTRACTING' as const;

describe('OMS-REG-PRCM-04.5 marking a direct-contracting quote acceptable', () => {
  it('is offered', () => {
    expect(decisionOptions(DC)).toContain('ACCEPTABLE');
  });
});

describe('OMS-REG-PRCM-04.6 disqualifying a direct-contracting quote', () => {
  it('isn’t offered', () => {
    expect(decisionOptions(DC)).not.toContain('DISQUALIFIED');
  });
  it('a rejection from the server says only acceptable is allowed', () => {
    expect(
      rejectionText({
        __typename: 'OutcomeNotAllowedForDirectContracting',
        description: 'x',
      })
    ).toBe('A direct-contracting quote can only be marked acceptable.');
  });
});

describe('OMS-REG-PRCM-04.7 marking a direct-contracting quote preferred', () => {
  it('isn’t offered: no star', () => {
    expect(decisionOptions(DC)).not.toContain('PREFERRED');
  });
});

describe('OMS-REG-PRCM-EVL-09.2 a direct-contracting quote’s decision offers Acceptable only', () => {
  it('as the toggles and as the narrow screen’s single-select', () => {
    expect(decisionOptions(DC)).toEqual(['ACCEPTABLE']);
    expect(decisionSelectOptions(DC)).toEqual([
      { value: 'ACCEPTABLE', label: 'Acceptable' },
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-09.1 a direct-contracting line page shows prices once the rates are confirmed', () => {
  it('never starts price blind, whatever the preference lists', () => {
    expect(startsPriceBlind(DC, 'RFT', ['RFQ', 'RFT'])).toBe(false);
    expect(startsPriceBlind(DC, 'RFQ', ['RFQ', 'RFT'])).toBe(false);
  });
  it('shows prices with confirmed rates, none before', () => {
    const blind = startsPriceBlind(DC, 'RFT', ['RFT']);
    expect(pricesShown(INITIAL_PRICE_BLIND, blind, true)).toBe(true);
    expect(pricesShown(INITIAL_PRICE_BLIND, blind, false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-09.6 a direct-contracting line page has no Show prices switch', () => {
  it('shows no switch; a competitive tender does', () => {
    expect(showsPriceSwitch(DC)).toBe(false);
    expect(showsPriceSwitch('COMPETITIVE')).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-09.8 leaving the window unconfirmed shows the line without prices', () => {
  it('opens the window as the line opens; leaving it keeps prices hidden', () => {
    const blind = startsPriceBlind(DC, null, []);
    const opened = arriveAtLine(INITIAL_PRICE_BLIND, blind, false);
    expect(opened.awaitingRates).toBe(true);
    const left = ratesWindowClosed(opened, false);
    expect(pricesShown(left, blind, false)).toBe(false);
  });
  it('shows Exchange rates in the switch’s place to open it again', () => {
    expect(showsRatesButton(DC, false)).toBe(true);
    expect(showsRatesButton(DC, true)).toBe(false);
    expect(showsRatesButton('COMPETITIVE', false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-09.3 the list shows acceptable quotes in place of a preferred one', () => {
  it('has no Preferred quote or Total column, and Acceptable in its place', () => {
    expect(showsPreferredColumns(DC)).toBe(false);
    expect(acceptablePlace(DC)).toBe('preferredQuote');
    expect(showsPreferredColumns('COMPETITIVE')).toBe(true);
    expect(acceptablePlace('COMPETITIVE')).toBe('end');
  });
  it('its summary counts the lines with an acceptable quote', () => {
    const counts = [
      { acceptableCount: 1 },
      { acceptableCount: 0 },
      { acceptableCount: 2 },
    ];
    expect(linesWithAcceptableQuote(counts)).toBe(2);
    const summary: EvaluationSummary = {
      lineCount: 3,
      linesWithNoQuotes: 1,
      linesWithQuotes: 2,
      evaluatedLines: 1,
      linesWithPreferredQuote: 0,
    };
    expect(summaryText(summary, summaryAcceptableLines(DC, counts))).toBe(
      '3 lines · 1 with no quotes · 1 of 2 evaluated · 2 with an acceptable quote'
    );
    expect(summaryAcceptableLines('COMPETITIVE', counts)).toBeUndefined();
    expect(summaryText(summary)).toBe(
      '3 lines · 1 with no quotes · 1 of 2 evaluated · 0 with a preferred quote'
    );
  });
});

describe('OMS-REG-PRCM-EVL-09.5 the list offers no views about preferred quotes', () => {
  it('offers All lines, Lines with no quotes and Quotes still to evaluate only', () => {
    expect(viewOptions(true, true).map(o => o.value)).toEqual([
      '',
      'LINES_WITH_NO_QUOTES',
      'QUOTES_STILL_TO_EVALUATE',
    ]);
    expect(viewOptions(true).map(o => o.value)).toContain(
      'NO_PREFERRED_QUOTE_YET'
    );
  });
  it('a preferred view reads as All lines', () => {
    expect(
      effectiveView({ show: 'NO_PREFERRED_QUOTE_YET' }, true, true)
    ).toBeUndefined();
    expect(
      linesFilter({ show: 'CHEAPEST_QUOTE_NOT_PREFERRED' }, '', true, true)
    ).toEqual({});
    expect(
      linesFilter({ show: 'QUOTES_STILL_TO_EVALUATE' }, '', true, true)
    ).toEqual({ view: 'QUOTES_STILL_TO_EVALUATE' });
  });
});

describe('OMS-REG-PRCM-EVL-09.7 two acceptable direct-contracting quotes are ranked and adjusted', () => {
  it('the line page shows the rank and adjustment columns as on a competitive tender', () => {
    // The columns don't depend on how the tender is sourced: with prices
    // and an acceptable quote, rank and adjustment show.
    const quotes = [
      { evaluationOutcome: 'ACCEPTABLE' },
      { evaluationOutcome: 'ACCEPTABLE' },
    ] as LineQuote[];
    const shown = quoteColumnVisibility(true, quotes);
    expect(shown.rank).toBe(true);
    expect(shown.priceAdjustmentPercent).toBe(true);
  });
  it('ranks the two acceptable quotes and lets them take a price adjustment', () => {
    // A direct-contracting line opens with prices (never price blind), and
    // its two acceptable quotes are ranked by hand and adjusted as a
    // competitive line's are: the rank select offers 1 and 2, a pick sends
    // the rank, and the +/- % input sends the adjustment.
    const showPrices = !startsPriceBlind('DIRECT_CONTRACTING', 'RFQ', [
      'RFQ',
      'RFT',
    ]);
    expect(showPrices).toBe(true);
    const first = {
      id: 'dc1',
      evaluationOutcome: 'ACCEPTABLE',
      rank: 1,
      priceAdjustmentPercent: 0,
    } as LineQuote;
    const second = {
      id: 'dc2',
      evaluationOutcome: 'ACCEPTABLE',
      rank: 2,
      priceAdjustmentPercent: 0,
    } as LineQuote;
    const line = { quotes: [first, second] };
    expect(rankCell(line, second, showPrices, 'edit')).toBe('select');
    expect(rankOptions(line).map(option => option.value)).toEqual(['1', '2']);
    expect(rankChange('t1', line, second, '1')).toEqual({
      tenderId: 't1',
      id: 'dc2',
      rank: 1,
    });
    expect(adjustmentEditable(showPrices, 'edit')).toBe(true);
    expect(adjustmentChange('t1', first, 10)).toEqual({
      tenderId: 't1',
      id: 'dc1',
      priceAdjustmentPercent: 10,
    });
  });
});
