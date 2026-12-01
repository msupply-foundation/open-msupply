import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  acceptablePlace,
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
  savedLine,
} from './judging';
import {
  adjustmentText,
  quoteColumnVisibility,
  rankText,
  showsLowest,
  showsRankCheapestFirst,
  type LineQuote,
  type PageLine,
} from './linePage';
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
  it('its summary counts the lines with an acceptable quote, as the server counts them', () => {
    const summary: EvaluationSummary = {
      lineCount: 5,
      linesWithNoQuotes: 1,
      linesWithQuotes: 4,
      evaluatedLines: 2,
      linesWithPreferredQuote: 0,
      linesWithAcceptableQuote: 3,
    };
    expect(summaryAcceptableLines(DC, summary)).toBe(3);
    expect(summaryText(summary, summaryAcceptableLines(DC, summary))).toBe(
      '5 lines · 1 with no quotes · 2 of 4 evaluated · 3 with an acceptable quote'
    );
    expect(summaryAcceptableLines('COMPETITIVE', summary)).toBeUndefined();
    expect(
      summaryText(summary, summaryAcceptableLines('COMPETITIVE', summary))
    ).toBe(
      '5 lines · 1 with no quotes · 2 of 4 evaluated · 0 with a preferred quote'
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
  // A direct-contracting line opens with prices (never price blind). Its
  // supplier's two acceptable products are ranked by cost, can be ranked by
  // hand and take a price adjustment, as a competitive line's quotes do: the
  // page offers the same controls, sends the same requests and shows the
  // ranks and adjusted costs the server answers with.
  const showPrices = !startsPriceBlind('DIRECT_CONTRACTING', 'RFQ', [
    'RFQ',
    'RFT',
  ]);
  // The server's answer on arrival: ranked by cost, the cheaper first.
  const first = {
    id: 'dc1',
    supplierName: 'Aspen',
    manufacturer: 'Maker A',
    evaluationOutcome: 'ACCEPTABLE',
    rank: 1,
    isLowest: true,
    unitCost: 1,
    priceAdjustmentPercent: 0,
    adjustedUnitCost: 1,
    totalInStoreCurrency: 500,
  } as LineQuote;
  const second = {
    id: 'dc2',
    supplierName: 'Aspen',
    manufacturer: 'Maker B',
    evaluationOutcome: 'ACCEPTABLE',
    rank: 2,
    isLowest: false,
    unitCost: 1.2,
    priceAdjustmentPercent: 0,
    adjustedUnitCost: 1.2,
    totalInStoreCurrency: 600,
  } as LineQuote;
  const line = { id: 'dcl', quotes: [first, second] };

  it('shows the two quotes ranked, with prices, and offers the rank select on each', () => {
    expect(showPrices).toBe(true);
    expect(quoteColumnVisibility(showPrices).rank).toBe(true);
    expect(line.quotes.map(rankText)).toEqual(['1', '2']);
    expect(rankCell(line, first, showPrices, 'edit')).toBe('select');
    expect(rankCell(line, second, showPrices, 'edit')).toBe('select');
    expect(rankOptions(line).map(option => option.value)).toEqual(['1', '2']);
  });

  it('ranks the second first by hand and shows the swap the server answers with', () => {
    expect(rankChange('t1', line, second, '1')).toEqual({
      tenderId: 't1',
      id: 'dc2',
      rank: 1,
    });
    // The server answers in its own order (by supplier name): the page keeps
    // the rows where they are and shows the swapped ranks.
    const merged = savedLine(line, {
      id: 'dcl',
      quotes: [
        { ...second, rank: 1 },
        { ...first, rank: 2 },
      ],
    });
    expect(merged?.quotes.map(q => q.id)).toEqual(['dc1', 'dc2']);
    expect(merged?.quotes.map(rankText)).toEqual(['2', '1']);
    expect(
      showsRankCheapestFirst(
        { isRankedByHand: true } as PageLine,
        showPrices,
        true
      )
    ).toBe(true);
  });

  // The line page doesn't offer the adjustment in v1 (rules § adjusted price);
  // a quote adjusted through the API still shows the Lowest mark and ranks the
  // server answers with.
  it('shows the Lowest mark and ranks the server answers with for an adjusted quote', () => {
    expect(Object.keys(quoteColumnVisibility(showPrices))).not.toContain(
      'priceAdjustmentPercent'
    );
    expect(adjustmentEditable(showPrices, 'edit')).toBe(true);
    expect(adjustmentChange('t1', first, 30)).toEqual({
      tenderId: 't1',
      id: 'dc1',
      priceAdjustmentPercent: 30,
    });
    // +30% on the first makes it 1.30 a unit: the second is now the lowest
    // and, while the line follows cost, ranked first.
    const answer =
      savedLine(line, {
        id: 'dcl',
        quotes: [
          { ...second, isLowest: true, rank: 1 },
          {
            ...first,
            priceAdjustmentPercent: 30,
            adjustedUnitCost: 1.3,
            isLowest: false,
            rank: 2,
          },
        ],
      })?.quotes ?? [];
    expect(adjustmentText(answer[0])).toBe('30%');
    expect(showsLowest(answer[0], showPrices)).toBe(false);
    expect(showsLowest(answer[1], showPrices)).toBe(true);
    expect(answer.map(rankText)).toEqual(['2', '1']);
    // The adjustment changes no total.
    expect(answer[0].totalInStoreCurrency).toBe(first.totalInStoreCurrency);
  });
});
