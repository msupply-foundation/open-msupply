import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import { formatCurrency, localisedDateTime } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  canOpenLine,
  defaultColumnVisibility,
  effectiveView,
  emptyListText,
  evaluatedText,
  deliveryMethodText,
  deliveryTimeText,
  EXTRA_COLUMN_IDS,
  inLineNumberOrder,
  isBeforeQuotes,
  showsFilterBar,
  lineTint,
  linesFilter,
  lineTotal,
  manufacturerText,
  offeredPackSize,
  offeredPacks,
  offeredQuantity,
  preferredQuote,
  preferredQuoteText,
  pricePerPackText,
  quotedCurrency,
  quotesCloseNotice,
  quotesDueText,
  quotesText,
  ratesConfirmed,
  ratesReadOnly,
  shelfLifeText,
  showsNotCheapest,
  showsTotalColumn,
  summaryText,
  totalHeader,
  totalQuotedText,
  viewOptions,
  type EvaluationLine,
  type EvaluationSummary,
  type PreferredQuote,
  type TenderStatus,
} from './evaluateList';

// The Evaluate tab's list of lines, from the behaviours'
// briefs (spec/procurement/evaluation cases EVL-07, EVL-01; ui-surface EV1).

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

const quote = (over: Partial<PreferredQuote> = {}): PreferredQuote => ({
  id: 'q1',
  supplierName: 'Aspen Pharmacare',
  manufacturerName: 'Aspen',
  offeredNumberOfPacks: 100,
  offeredPackSize: 60,
  offeredQuantity: 6000,
  pricePerPack: 12.5,
  currencyCode: 'EUR',
  totalInQuoteCurrency: 1250,
  totalInStoreCurrency: 1400,
  deliveryTime: '10 weeks',
  deliveryMethod: 'SEA',
  shelfLife: '24 months',
  ...over,
});

const line = (over: Partial<EvaluationLine> = {}): EvaluationLine => ({
  id: 'l1',
  lineNumber: 1,
  item: { id: 'i1', code: 'ABC123', name: 'Amoxicillin 250mg' },
  itemName: null,
  unitName: 'Tablet',
  productSpecifications: null,
  packSize: 60,
  numberOfPacks: 100,
  totalQuantity: 6000,
  supplyConditions: null,
  internalComment: null,
  quoteCount: 0,
  supplierCount: 0,
  evaluatedCount: 0,
  acceptableCount: 0,
  disqualifiedCount: 0,
  isEvaluated: false,
  preferredQuoteState: 'NO_QUOTES_RECEIVED',
  preferredIsNotCheapest: false,
  preferredQuote: null,
  ...over,
});

const preferredLine = (over: Partial<EvaluationLine> = {}) =>
  line({
    quoteCount: 3,
    supplierCount: 3,
    evaluatedCount: 2,
    acceptableCount: 2,
    preferredQuoteState: 'PREFERRED',
    preferredQuote: quote(),
    ...over,
  });

const NOW = new Date('2026-11-11T12:00:00Z');
const TOMORROW = '2026-11-12T12:00:00Z';
const YESTERDAY = '2026-11-10T12:00:00Z';

describe('OMS-REG-PRCM-EVL-07.1 empty state before quotes, with the response deadline', () => {
  it('shows no filter bar before quotes arrive: no search, no Show, no toolbar Exchange rates', () => {
    for (const status of STATUSES)
      expect(showsFilterBar(status)).toBe(
        !['PLANNING', 'CONFIRMED', 'ADVERTISED'].includes(status)
      );
    expect(showsFilterBar(undefined)).toBe(false);
  });

  it('shows the empty state only while the tender is Advertised or before', () => {
    expect(STATUSES.filter(isBeforeQuotes)).toEqual([
      'PLANNING',
      'CONFIRMED',
      'ADVERTISED',
    ]);
  });

  it('says when quotes are due, and when they were due once the deadline has passed', () => {
    expect(quotesDueText(TOMORROW, NOW)).toBe(
      `Quotes are due by ${localisedDateTime(TOMORROW)}.`
    );
    expect(quotesDueText(YESTERDAY, NOW)).toBe(
      `Quotes were due by ${localisedDateTime(YESTERDAY)}.`
    );
    expect(quotesDueText(null, NOW)).toBe('');
  });
});

describe('Tab states: the quotes-close notice (ui-surface EV1 › tab states)', () => {
  it('shows at Responses Received before the response deadline only', () => {
    expect(quotesCloseNotice('RESPONSES_RECEIVED', TOMORROW, NOW)).toBe(
      `Quotes close on ${localisedDateTime(TOMORROW)}. They can be evaluated after that.`
    );
    expect(
      quotesCloseNotice('RESPONSES_RECEIVED', YESTERDAY, NOW)
    ).toBeUndefined();
    for (const status of STATUSES.filter(s => s !== 'RESPONSES_RECEIVED'))
      expect(quotesCloseNotice(status, TOMORROW, NOW)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-07.3 every line in line-number order', () => {
  it('lists every line, in line-number order', () => {
    const lines = [
      line({ id: 'c', lineNumber: 3 }),
      line({ id: 'a', lineNumber: 1 }),
      line({ id: 'b', lineNumber: 2 }),
    ];
    expect(inLineNumberOrder(lines).map(l => l.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the same array when the server already sent them in order', () => {
    const lines = [line({ lineNumber: 1 }), line({ lineNumber: 2 })];
    expect(inLineNumberOrder(lines)).toBe(lines);
  });
});

describe('OMS-REG-PRCM-EVL-07.4 a preferred quote shows its supplier', () => {
  it('reads the preferred supplier, not muted', () => {
    expect(preferredQuoteText(preferredLine())).toEqual({
      text: 'Aspen Pharmacare',
      muted: false,
    });
  });
});

describe('OMS-REG-PRCM-EVL-07.5 a line with no quotes reads "No quotes received"', () => {
  it('reads No quotes received, and its Quotes cell is blank', () => {
    const noQuotes = line();
    expect(preferredQuoteText(noQuotes).text).toBe('No quotes received');
    expect(quotesText(noQuotes)).toBe('');
  });
});

describe('OMS-REG-PRCM-EVL-07.6 quotes judged, none preferred, read "No preferred quote"', () => {
  it('reads No preferred quote, muted', () => {
    expect(
      preferredQuoteText(
        line({
          quoteCount: 2,
          evaluatedCount: 1,
          disqualifiedCount: 1,
          preferredQuoteState: 'NO_PREFERRED_QUOTE',
        })
      )
    ).toEqual({ text: 'No preferred quote', muted: true });
  });
});

describe('OMS-REG-PRCM-EVL-07.7 quotes none judged read "Not evaluated"', () => {
  it('reads Not evaluated, muted', () => {
    expect(
      preferredQuoteText(
        line({ quoteCount: 2, preferredQuoteState: 'NOT_EVALUATED' })
      )
    ).toEqual({ text: 'Not evaluated', muted: true });
  });
});

describe('OMS-REG-PRCM-EVL-07.8 the Evaluated count', () => {
  it('reads "n of m", muted, while some are left', () => {
    expect(evaluatedText(line({ quoteCount: 3, evaluatedCount: 1 }))).toEqual({
      text: '1 of 3',
      muted: true,
    });
  });

  it('reads All when every quote is acceptable or disqualified', () => {
    expect(evaluatedText(line({ quoteCount: 3, evaluatedCount: 3 }))).toEqual({
      text: 'All',
      muted: false,
    });
  });

  it('is blank for a line with no quotes', () => {
    expect(evaluatedText(line())).toBeUndefined();
  });
});

describe("the preferred quote's manufacturer, delivery time and method read as the supplier's quote does (evaluation ui-surface EV1)", () => {
  it("shows the linked manufacturer's name in open mSupply, or as the supplier wrote it", () => {
    expect(
      manufacturerText(
        preferredLine({
          preferredQuote: quote({ manufacturerName: 'Zeta Labs' }),
        })
      )
    ).toBe('Zeta Labs');
  });

  it('shows the delivery time as the supplier gave it', () => {
    expect(deliveryTimeText(preferredLine())).toBe('10 weeks');
    expect(
      deliveryTimeText(
        preferredLine({
          preferredQuote: quote({ deliveryTime: 'About 3 months' }),
        })
      )
    ).toBe('About 3 months');
  });

  it('OMS-REG-PRCM-SRC-07.30 shows Sea, Air or Road in words, and any other method as the supplier gave it', () => {
    const method = (deliveryMethod: string) =>
      deliveryMethodText(
        preferredLine({ preferredQuote: quote({ deliveryMethod }) })
      );
    expect(method('SEA')).toBe('Sea');
    expect(method('AIR')).toBe('Air');
    expect(method('ROAD')).toBe('Road');
    expect(method('Courier')).toBe('Courier');
  });
});

describe('OMS-REG-PRCM-EVL-07.19 the preferred quote’s manufacturer, packs, pack size and quantity', () => {
  it('reads them from the preferred quote, not from the line’s own request', () => {
    // The line asks for 100 packs of 60 (6000); the preferred quote offers
    // different figures, and the columns show the offer.
    const preferred = preferredLine({
      numberOfPacks: 100,
      packSize: 60,
      totalQuantity: 6000,
      preferredQuote: quote({
        manufacturerName: 'Aspen',
        offeredNumberOfPacks: 80,
        offeredPackSize: 30,
        offeredQuantity: 2400,
      }),
    });
    expect(manufacturerText(preferred)).toBe('Aspen');
    expect(offeredPacks(preferred)).toBe(80);
    expect(offeredPackSize(preferred)).toBe(30);
    expect(offeredQuantity(preferred)).toBe(2400);
    expect(quotedCurrency(preferred)).toBe('EUR');
    expect(shelfLifeText(preferred)).toBe('24 months');
  });

  it('shows none of it on a line whose state isn’t PREFERRED, whatever quote it carries', () => {
    for (const state of [
      'NOT_EVALUATED',
      'NO_PREFERRED_QUOTE',
      'NO_QUOTES_RECEIVED',
    ] as const) {
      const unpreferred = line({
        quoteCount: 2,
        preferredQuoteState: state,
        preferredQuote: quote(),
      });
      expect(preferredQuote(unpreferred)).toBeNull();
      expect(manufacturerText(unpreferred)).toBeUndefined();
      expect(deliveryTimeText(unpreferred)).toBe('');
      expect(deliveryMethodText(unpreferred)).toBe('');
      expect(offeredPacks(unpreferred)).toBeUndefined();
      expect(offeredPackSize(unpreferred)).toBeUndefined();
      expect(offeredQuantity(unpreferred)).toBeUndefined();
      expect(lineTotal(unpreferred, true, 'USD')).toBe('');
      expect(pricePerPackText(unpreferred)).toBe('');
      expect(totalQuotedText(unpreferred)).toBe('');
      expect(
        showsNotCheapest({ ...unpreferred, preferredIsNotCheapest: true }, true)
      ).toBe(false);
    }
  });
});

describe('A preferred quote in a currency with no code', () => {
  it('shows its price per pack and total as plain numbers, rather than failing', () => {
    // Some sites' currencies have an empty code, which Intl can't format
    // money in: it throws a RangeError.
    const noCode = line({
      quoteCount: 2,
      preferredQuoteState: 'PREFERRED',
      preferredQuote: quote({
        currencyCode: '',
        pricePerPack: 12.5,
        totalInQuoteCurrency: 625,
      }),
    });
    expect(pricePerPackText(noCode)).toBe('12.50');
    expect(totalQuotedText(noCode)).toBe('625.00');
    expect(lineTotal(noCode, false, 'USD')).toBe('625.00');
  });
});

describe('Row marks (ui-surface EV1 › row marks)', () => {
  it('tints a line with no quotes as a warning and one with a preferred quote as a success', () => {
    expect(lineTint(line())).toBe('warning');
    expect(lineTint(preferredLine())).toBe('success');
    expect(
      lineTint(line({ quoteCount: 1, preferredQuoteState: 'NOT_EVALUATED' }))
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-07.15 "Not the cheapest" once the rates are confirmed', () => {
  it('marks a preferred quote with a cheaper quote beside it', () => {
    expect(
      showsNotCheapest(preferredLine({ preferredIsNotCheapest: true }), true)
    ).toBe(true);
    expect(showsNotCheapest(preferredLine(), true)).toBe(false);
  });

  it('marks nothing on a line with no preferred quote', () => {
    expect(
      showsNotCheapest(
        line({
          quoteCount: 2,
          preferredQuoteState: 'NO_PREFERRED_QUOTE',
          preferredIsNotCheapest: true,
        }),
        true
      )
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-07.20 no "Not the cheapest" until the rates are confirmed', () => {
  it('marks no line while the rates are not confirmed', () => {
    expect(ratesConfirmed(null)).toBe(false);
    expect(
      showsNotCheapest(
        preferredLine({ preferredIsNotCheapest: true }),
        ratesConfirmed(null)
      )
    ).toBe(false);
    expect(ratesConfirmed('2026-11-11T10:00:00Z')).toBe(true);
  });
});

describe('Total: in the store’s currency once the rates are confirmed (ui-surface EV1 › Total)', () => {
  it('shows the preferred quote’s total in the currency quoted until the rates are confirmed', () => {
    expect(lineTotal(preferredLine(), false, 'USD')).toBe(
      formatCurrency(1250, 'EUR')
    );
    expect(totalHeader(false, 'USD')).toBe('Total');
  });

  it('shows it in the store’s currency once they are', () => {
    expect(lineTotal(preferredLine(), true, 'USD')).toBe(
      formatCurrency(1400, 'USD')
    );
    expect(totalHeader(true, 'USD')).toBe('Total (USD)');
  });

  it('keeps the currency quoted for a quote the tender has no rate for', () => {
    expect(
      lineTotal(
        preferredLine({
          preferredQuote: quote({ totalInStoreCurrency: null }),
        }),
        true,
        'USD'
      )
    ).toBe(formatCurrency(1250, 'EUR'));
  });

  it('shows the column once any line has a preferred quote', () => {
    const summary: EvaluationSummary = {
      lineCount: 3,
      linesWithNoQuotes: 1,
      linesWithQuotes: 2,
      evaluatedLines: 1,
      linesWithPreferredQuote: 0,
      linesWithAcceptableQuote: 0,
    };
    expect(showsTotalColumn(summary)).toBe(false);
    expect(showsTotalColumn({ ...summary, linesWithPreferredQuote: 1 })).toBe(
      true
    );
    expect(showsTotalColumn(undefined)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-07.9 the tab’s summary', () => {
  it('counts the lines, those with no quotes, the evaluated of those with quotes, and those with a preferred quote', () => {
    expect(
      summaryText({
        lineCount: 5,
        linesWithNoQuotes: 1,
        linesWithQuotes: 4,
        evaluatedLines: 2,
        linesWithPreferredQuote: 1,
        linesWithAcceptableQuote: 1,
      })
    ).toBe(
      '5 lines · 1 with no quotes · 2 of 4 evaluated · 1 with a preferred quote'
    );
  });

  it('counts one line in the singular', () => {
    expect(
      summaryText({
        lineCount: 1,
        linesWithNoQuotes: 0,
        linesWithQuotes: 1,
        evaluatedLines: 1,
        linesWithPreferredQuote: 1,
        linesWithAcceptableQuote: 1,
      })
    ).toMatch(/^1 line · /);
  });
});

describe('OMS-REG-PRCM-EVL-07.10 Lines with no quotes lists only those lines', () => {
  it('reads the list with that view', () => {
    expect(linesFilter({ show: 'LINES_WITH_NO_QUOTES' }, '', false)).toEqual({
      view: 'LINES_WITH_NO_QUOTES',
    });
  });
});

describe('OMS-REG-PRCM-EVL-07.11 Quotes still to evaluate lists only lines with a quote not evaluated', () => {
  it('reads the list with that view', () => {
    expect(
      linesFilter({ show: 'QUOTES_STILL_TO_EVALUATE' }, '', false)
    ).toEqual({ view: 'QUOTES_STILL_TO_EVALUATE' });
  });
});

describe('OMS-REG-PRCM-EVL-07.12 No preferred quote yet lists only lines with quotes and no preferred quote', () => {
  it('reads the list with that view', () => {
    expect(linesFilter({ show: 'NO_PREFERRED_QUOTE_YET' }, '', false)).toEqual({
      view: 'NO_PREFERRED_QUOTE_YET',
    });
  });
});

describe('OMS-REG-PRCM-EVL-07.13 Cheapest quote not preferred lists only lines whose preferred quote has a cheaper one', () => {
  it('reads the list with that view once the rates are confirmed', () => {
    expect(
      linesFilter({ show: 'CHEAPEST_QUOTE_NOT_PREFERRED' }, '', true)
    ).toEqual({ view: 'CHEAPEST_QUOTE_NOT_PREFERRED' });
  });
});

describe('OMS-REG-PRCM-EVL-07.14 Cheapest quote not preferred isn’t offered until the rates are confirmed', () => {
  const labels = (confirmed: boolean) =>
    viewOptions(confirmed).map(option => option.label);

  it('offers All lines and the three other views before the rates are confirmed', () => {
    expect(labels(false)).toEqual([
      'All lines',
      'Lines with no quotes',
      'Quotes still to evaluate',
      'No preferred quote yet',
    ]);
  });

  it('offers Cheapest quote not preferred once they are', () => {
    expect(labels(true)).toEqual([
      'All lines',
      'Lines with no quotes',
      'Quotes still to evaluate',
      'No preferred quote yet',
      'Cheapest quote not preferred',
    ]);
  });

  it('reads the view as All lines while it isn’t offered', () => {
    expect(
      effectiveView({ show: 'CHEAPEST_QUOTE_NOT_PREFERRED' }, false)
    ).toBeUndefined();
    expect(
      linesFilter({ show: 'CHEAPEST_QUOTE_NOT_PREFERRED' }, '', false)
    ).toEqual({});
  });

  it('opens on All lines', () => {
    expect(linesFilter({ show: null }, '', true)).toEqual({});
    expect(linesFilter({}, '', true)).toEqual({});
  });
});

describe('OMS-REG-PRCM-EVL-07.16 searching by item code or name narrows the list', () => {
  it('reads the list with the search, trimmed, beside the view', () => {
    expect(linesFilter({ show: null }, '  amox ', false)).toEqual({
      itemCodeOrName: 'amox',
    });
    expect(linesFilter({ show: 'LINES_WITH_NO_QUOTES' }, 'ABC', false)).toEqual(
      { view: 'LINES_WITH_NO_QUOTES', itemCodeOrName: 'ABC' }
    );
  });

  it('says "No lines match." when nothing does', () => {
    expect(emptyListText(true)).toBe('No lines match.');
  });
});

describe('OMS-REG-PRCM-EVL-07.17 opening a line with quotes opens its line page', () => {
  it('opens a line with quotes', () => {
    expect(canOpenLine(line({ quoteCount: 1 }))).toBe(true);
    expect(canOpenLine(preferredLine())).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-07.18 a line with no quotes can’t be opened', () => {
  it('doesn’t open a line with no quotes', () => {
    expect(canOpenLine(line())).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-07.2 the PRD’s extra columns can be added from the column settings', () => {
  // The ids in e2e/TESTIDS.md › Procurement › Evaluate, written out here so a
  // renamed id fails this test. The table builds each extra column's id from
  // EXTRA_COLUMN, so the hidden list follows the table.
  const EXPECTED = [
    'suppliersQuoting',
    'disqualified',
    'requestedNumberOfPacks',
    'requestedPackSize',
    'requestedTotal',
    'productSpecifications',
    'supplyConditions',
    'internalComment',
    'pricePerPack',
    'currency',
    'totalQuoted',
    'deliveryTime',
    'deliveryMethod',
    'shelfLife',
  ];

  it('lists every extra column, hidden until it is added', () => {
    expect([...EXTRA_COLUMN_IDS]).toEqual(EXPECTED);
    const visibility = defaultColumnVisibility();
    expect(Object.keys(visibility)).toEqual(EXPECTED);
    expect(Object.values(visibility).every(shown => shown === false)).toBe(
      true
    );
  });
});

describe('OMS-REG-PRCM-EVL-01.12 before quotes arrive, Exchange rates is disabled with its reason', () => {
  it('is only under the empty state then, the toolbar not shown', () => {
    expect(showsFilterBar('ADVERTISED')).toBe(false);
    expect(showsFilterBar('RESPONSES_RECEIVED')).toBe(true);
  });

  it('is disabled while the tab shows its empty state, until Responses Received', () => {
    for (const status of STATUSES)
      expect(isBeforeQuotes(status)).toBe(
        ['PLANNING', 'CONFIRMED', 'ADVERTISED'].includes(status)
      );
    expect(commonEn['tender.evaluation.exchange-rates-before-quotes']).toBe(
      'Exchange rates can be set once quotes have arrived.'
    );
  });
});

describe('OMS-REG-PRCM-EVL-01.13 on a finalised tender the rates are read only', () => {
  it('opens the window read only at Finalised, editable before', () => {
    expect(ratesReadOnly('FINALISED', true)).toBe(true);
    expect(ratesReadOnly('EVALUATION', true)).toBe(false);
  });

  it('opens it read only without the "create and edit tenders" ability', () => {
    expect(ratesReadOnly('EVALUATION', false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-01.20 the rates can change at Negotiation & Award', () => {
  it('opens the window editable at Responses Received, Evaluation and Negotiation & Award', () => {
    expect(STATUSES.filter(status => !ratesReadOnly(status, true))).toEqual([
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
    ]);
  });
});

describe('Without "view suppliers’ quotes" the list shows no quotes (rules § abilities)', () => {
  it('says the data can’t be viewed', () => {
    expect(emptyListText(false)).toBe('No permission to view this data');
  });
});
