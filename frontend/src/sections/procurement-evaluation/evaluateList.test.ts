import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import { formatCurrency, localisedDate, localisedDateTime } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  canOpenLine,
  defaultColumnVisibility,
  effectiveView,
  emptyListText,
  deliveryMethodText,
  deliveryTimeText,
  DEFAULT_FILTER,
  EXTRA_COLUMN_IDS,
  inLineNumberOrder,
  isBeforeQuotes,
  isReviewed,
  showsFilterBar,
  lineTint,
  linesFilter,
  lineTotal,
  manufacturerText,
  offeredPackSize,
  offeredPacks,
  offeredQuantity,
  preferredQuote,
  preferredQuoteCell,
  pricePerPackText,
  quotedCurrency,
  quotesCloseNotice,
  quotesDueText,
  quotesText,
  ratesConfirmed,
  ratesReadOnly,
  shelfLifeText,
  showsNotCheapest,
  showsPreferredDetails,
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
/** Midnight at the start of 13 Nov, in the user's own time zone. */
const MIDNIGHT = new Date(2026, 10, 13, 0, 0).toISOString();

const summary = (over: Partial<EvaluationSummary> = {}): EvaluationSummary => ({
  lineCount: 10,
  linesWithNoQuotes: 2,
  linesWithQuotes: 8,
  evaluatedLines: 3,
  linesWithPreferredQuote: 1,
  linesWithAcceptableQuote: 4,
  linesNotReviewed: 6,
  linesCheapestNotPreferred: 1,
  linesNoPreferredQuoteYet: 7,
  linesQuotesStillToEvaluate: 5,
  ...over,
});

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

  it('says when quotes close, and when they were due once the deadline has passed', () => {
    expect(quotesDueText(TOMORROW, NOW)).toBe(
      `Quotes close at ${localisedDateTime(TOMORROW)} (tomorrow). You can evaluate them after that.`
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
      `Quotes close at ${localisedDateTime(TOMORROW)} (tomorrow). You can evaluate them after that.`
    );
    expect(
      quotesCloseNotice('RESPONSES_RECEIVED', YESTERDAY, NOW)
    ).toBeUndefined();
    for (const status of STATUSES.filter(s => s !== 'RESPONSES_RECEIVED'))
      expect(quotesCloseNotice(status, TOMORROW, NOW)).toBeUndefined();
  });
});

describe('Tab states: a deadline at midnight reads as the end of the day before (#3010)', () => {
  it('says "midnight at the end of" the 12th for 00:00 on the 13th, counted from that day', () => {
    // "13/11/2026, 00:00" was read as the end of the 13th.
    expect(
      quotesCloseNotice(
        'RESPONSES_RECEIVED',
        MIDNIGHT,
        new Date(2026, 10, 12, 9, 0)
      )
    ).toBe(
      `Quotes close at midnight at the end of ${localisedDate(new Date(2026, 10, 12))} (today). You can evaluate them after that.`
    );
  });

  it('says "bids" on an RFT', () => {
    expect(commonEn['tender.evaluation.quotes-close-at_bid']).toBe(
      'Bids close at {{when}}. You can evaluate them after that.'
    );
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
  it('reads the preferred supplier, with a tick', () => {
    expect(preferredQuoteCell(preferredLine())).toEqual({
      text: 'Aspen Pharmacare',
      tone: 'plain',
      tick: true,
    });
  });
});

describe('OMS-REG-PRCM-EVL-07.5 a line with no quotes reads "No quotes received"', () => {
  it('reads No quotes received in plain text, as the row tint already marks it, and its Quotes cell is blank', () => {
    const noQuotes = line();
    expect(preferredQuoteCell(noQuotes)).toEqual({
      text: 'No quotes received',
      tone: 'plain',
      tick: false,
    });
    expect(quotesText(noQuotes)).toBe('');
  });
});

describe('OMS-REG-PRCM-EVL-07.7 quotes none judged read "Not evaluated"', () => {
  it('reads Not evaluated, muted', () => {
    expect(
      preferredQuoteCell(
        line({ quoteCount: 2, preferredQuoteState: 'NOT_EVALUATED' })
      )
    ).toEqual({ text: 'Not evaluated', tone: 'muted', tick: false });
  });
});

describe('OMS-REG-PRCM-EVL-07.26 some quotes marked, none preferred, reads how many', () => {
  it('reads "n of m marked", muted', () => {
    expect(
      preferredQuoteCell(
        line({
          quoteCount: 3,
          evaluatedCount: 2,
          acceptableCount: 1,
          disqualifiedCount: 1,
          preferredQuoteState: 'NO_PREFERRED_QUOTE',
        })
      )
    ).toEqual({ text: '2 of 3 marked', tone: 'muted', tick: false });
  });
});

describe('OMS-REG-PRCM-EVL-07.22 every quote marked, some acceptable, none preferred, reads "Choose a preferred quote"', () => {
  it('reads what is left to do, muted, with no tick', () => {
    const toChoose = line({
      quoteCount: 3,
      evaluatedCount: 3,
      acceptableCount: 2,
      disqualifiedCount: 1,
      preferredQuoteState: 'NO_PREFERRED_QUOTE',
    });
    expect(preferredQuoteCell(toChoose)).toEqual({
      text: 'Choose a preferred quote',
      tone: 'muted',
      tick: false,
    });
    expect(isReviewed(toChoose)).toBe(false);
    expect(lineTint(toChoose)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-07.21 a line is reviewed once it has a preferred quote, or every quote is disqualified', () => {
  const noneAcceptable = line({
    quoteCount: 2,
    evaluatedCount: 2,
    disqualifiedCount: 2,
    preferredQuoteState: 'NO_PREFERRED_QUOTE',
  });

  it('reads "No acceptable quote" with a tick when every quote is disqualified', () => {
    expect(preferredQuoteCell(noneAcceptable)).toEqual({
      text: 'No acceptable quote',
      tone: 'plain',
      tick: true,
    });
  });

  it('tints a reviewed line green, a line with no quotes orange, and any other line not at all', () => {
    expect(isReviewed(preferredLine())).toBe(true);
    expect(isReviewed(noneAcceptable)).toBe(true);
    expect(lineTint(preferredLine())).toBe('success');
    expect(lineTint(noneAcceptable)).toBe('success');
    expect(lineTint(line())).toBe('warning');
    expect(isReviewed(line())).toBe(false);
    expect(
      lineTint(line({ quoteCount: 1, preferredQuoteState: 'NOT_EVALUATED' }))
    ).toBeUndefined();
  });

  it('says "bids" on an RFT', () => {
    expect(commonEn['tender.evaluation.no-acceptable-quote_bid']).toBe(
      'No acceptable bid'
    );
    expect(commonEn['tender.evaluation.choose-preferred-quote_bid']).toBe(
      'Choose a preferred bid'
    );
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

  it('OMS-REG-PRCM-SRC-07.40 shows Sea, Air or Road in words, and any other method as the supplier gave it', () => {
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
});

describe('OMS-REG-PRCM-EVL-07.25 the preferred quote’s columns show once any line has a preferred quote', () => {
  it('shows Manufacturer, the offered figures and Total only then', () => {
    expect(showsPreferredDetails(summary({ linesWithPreferredQuote: 0 }))).toBe(
      false
    );
    expect(showsPreferredDetails(summary({ linesWithPreferredQuote: 1 }))).toBe(
      true
    );
    expect(showsPreferredDetails(undefined)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-07.10 Lines with no quotes lists only those lines', () => {
  it('reads the list with that view', () => {
    expect(linesFilter({ show: 'LINES_WITH_NO_QUOTES' }, false)).toEqual({
      view: 'LINES_WITH_NO_QUOTES',
    });
  });
});

describe('OMS-REG-PRCM-EVL-07.11 Quotes still to evaluate lists only lines with a quote not evaluated, on a direct-contracting tender', () => {
  it('reads the list with that view there, and not on a competitive tender, which no longer offers it', () => {
    expect(
      linesFilter({ show: 'QUOTES_STILL_TO_EVALUATE' }, false, true)
    ).toEqual({ view: 'QUOTES_STILL_TO_EVALUATE' });
    expect(linesFilter({ show: 'QUOTES_STILL_TO_EVALUATE' }, false)).toEqual(
      {}
    );
  });
});

describe('OMS-REG-PRCM-EVL-07.23 Not reviewed lists only the lines with quotes the evaluators aren’t done with', () => {
  it('reads the list with that view', () => {
    expect(linesFilter({ show: 'NOT_REVIEWED' }, false)).toEqual({
      view: 'NOT_REVIEWED',
    });
  });
});

describe('OMS-REG-PRCM-EVL-07.12 No preferred quote yet lists only lines with quotes and no preferred quote', () => {
  it('reads the list with that view', () => {
    expect(linesFilter({ show: 'NO_PREFERRED_QUOTE_YET' }, false)).toEqual({
      view: 'NO_PREFERRED_QUOTE_YET',
    });
  });
});

describe('OMS-REG-PRCM-EVL-07.13 Cheapest quote not preferred lists only lines whose preferred quote has a cheaper one', () => {
  it('reads the list with that view once the rates are confirmed', () => {
    expect(linesFilter({ show: 'CHEAPEST_QUOTE_NOT_PREFERRED' }, true)).toEqual(
      { view: 'CHEAPEST_QUOTE_NOT_PREFERRED' }
    );
  });
});

describe('OMS-REG-PRCM-EVL-07.14 Cheapest quote not preferred isn’t offered until the rates are confirmed', () => {
  const labels = (confirmed: boolean) =>
    viewOptions(confirmed, false, summary()).map(option => option.label);

  it('offers All items and the three other views before the rates are confirmed', () => {
    expect(labels(false)).toEqual([
      'All items',
      'No quotes (2)',
      'Not reviewed (6)',
      'No preferred quote (7)',
    ]);
  });

  it('offers Not the cheapest once they are', () => {
    expect(labels(true)).toEqual([
      'All items',
      'No quotes (2)',
      'Not reviewed (6)',
      'No preferred quote (7)',
      'Not the cheapest (1)',
    ]);
  });

  it('reads the view as All lines while it isn’t offered', () => {
    expect(
      effectiveView({ show: 'CHEAPEST_QUOTE_NOT_PREFERRED' }, false)
    ).toBeUndefined();
    expect(
      linesFilter({ show: 'CHEAPEST_QUOTE_NOT_PREFERRED' }, false)
    ).toEqual({});
  });

  it('opens on every line, with no filter on the bar', () => {
    expect(DEFAULT_FILTER).toEqual({});
    expect(linesFilter({ show: null }, true)).toEqual({});
    expect(linesFilter({}, true)).toEqual({});
  });
});

describe('OMS-REG-PRCM-EVL-07.24 each view Show offers says how many lines it lists, over the whole tender', () => {
  it('counts the lines with no quotes, not reviewed, with quotes and no preferred one, and not the cheapest', () => {
    const options = viewOptions(true, false, summary());
    expect(options.map(option => [option.value, option.label])).toEqual([
      ['', 'All items'],
      ['LINES_WITH_NO_QUOTES', 'No quotes (2)'],
      ['NOT_REVIEWED', 'Not reviewed (6)'],
      ['NO_PREFERRED_QUOTE_YET', 'No preferred quote (7)'],
      ['CHEAPEST_QUOTE_NOT_PREFERRED', 'Not the cheapest (1)'],
    ]);
  });

  it('offers the lines with no quotes and those still to evaluate on a direct-contracting tender, with their counts', () => {
    expect(
      viewOptions(true, true, summary()).map(option => option.label)
    ).toEqual(['All items', 'No quotes (2)', 'Quotes still to evaluate (5)']);
  });

  it('takes every count from the server, not from other counts', () => {
    expect(
      viewOptions(true, false, summary({ linesNoPreferredQuoteYet: 4 })).map(
        option => option.label
      )[3]
    ).toBe('No preferred quote (4)');
    expect(
      viewOptions(true, true, summary({ linesQuotesStillToEvaluate: 9 })).map(
        option => option.label
      )[2]
    ).toBe('Quotes still to evaluate (9)');
  });

  it('names no count until the counts are read, rather than "(0)"', () => {
    expect(viewOptions(true, false, undefined)).toEqual([
      { value: '', label: 'All items' },
      { value: 'LINES_WITH_NO_QUOTES', label: 'No quotes' },
      { value: 'NOT_REVIEWED', label: 'Not reviewed' },
      { value: 'NO_PREFERRED_QUOTE_YET', label: 'No preferred quote' },
      { value: 'CHEAPEST_QUOTE_NOT_PREFERRED', label: 'Not the cheapest' },
    ]);
    expect(
      viewOptions(true, true, undefined).map(option => option.label)
    ).toEqual(['All items', 'No quotes', 'Quotes still to evaluate']);
  });

  it('says "bids" on an RFT', () => {
    expect(commonEn['tender.evaluation.view-name-no-quotes_bid']).toBe(
      'No bids'
    );
    expect(commonEn['tender.evaluation.view-name-to-evaluate_bid']).toBe(
      'Bids still to evaluate'
    );
    expect(commonEn['tender.evaluation.view-no-quotes_bid']).toBe(
      'No bids ({{count}})'
    );
    expect(commonEn['tender.evaluation.view-no-preferred_bid']).toBe(
      'No preferred bid ({{count}})'
    );
  });
});

describe('OMS-REG-PRCM-EVL-07.16 searching by item code or name narrows the list', () => {
  it('reads the list with the search, trimmed, beside the view', () => {
    expect(linesFilter({ search: '  amox ' }, false)).toEqual({
      itemCodeOrName: 'amox',
    });
    expect(
      linesFilter({ show: 'LINES_WITH_NO_QUOTES', search: 'ABC' }, false)
    ).toEqual({ view: 'LINES_WITH_NO_QUOTES', itemCodeOrName: 'ABC' });
    expect(linesFilter({ search: null }, false)).toEqual({});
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
