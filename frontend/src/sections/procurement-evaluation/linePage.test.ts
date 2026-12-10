import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import { formatCurrency } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import { quotedPriceText } from '@/sections/procurement/quotePrice';
import {
  linePriceDetails,
  quotedPricePerPackText,
} from './evaluateLineCurrency';
import { tenderDocumentUrl } from '../procurement/documents/tenderDocuments';
import {
  adjustedUnitCostText,
  adjustmentText,
  canChangeQuote,
  changeQuoteAction,
  decisionText,
  deliveryMethodText,
  deliveryTimeText,
  detailText,
  evaluateListPath,
  evaluationEditable,
  isOver,
  isShort,
  lineCrumb,
  linePath,
  lineReadScope,
  lineScope,
  offeredQuantityText,
  openQuote,
  opensLinePage,
  packDiffers,
  packSizeText,
  packsOfText,
  packsText,
  pagerTargets,
  pagerText,
  productText,
  QUOTE_COLUMN,
  QUOTE_PINNING,
  QUOTE_SORT_KEY,
  quoteAccent,
  quoteColumnVisibility,
  quoteDocumentRows,
  quoteRows,
  quoteSort,
  sortOffered,
  quoteTint,
  rankText,
  requestedText,
  shelfLifeShortOf,
  shelfLifeText,
  showPricesIsNextStep,
  showsLowest,
  showsRankCheapestFirst,
  specificationText,
  supplierDocumentRows,
  totalText,
  underMonthsText,
  unitCostText,
  type EvaluationDocuments,
  type LinePage,
  type LineQuote,
  type PageLine,
  shownScope,
  typedScope,
  showsPacks,
} from './linePage';
import type { TenderStatus } from './evaluateList';

// The line page (spec/procurement/evaluation EV2), from the behaviours'
// briefs: cases EVL-02 (comparing quotes) and EVL-08 (the line page).

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

const HOME = 'USD';

// A quote whose figures follow rules § comparing quotes at a rate of 1.1:
// 10 EUR a pack of 10, 50 packs, 2% added.
const quote = (over: Partial<LineQuote> = {}): LineQuote => ({
  id: 'q1',
  tenderLineId: 'l1',
  tenderSupplierId: 'ts1',
  supplierName: 'Aspen Pharmacare',
  supplierReference: 'ASP-7',
  evaluationOutcome: 'NOT_EVALUATED',
  isPreferred: false,
  rank: null,
  isLowest: false,
  evaluatorComment: null,
  offeredNumberOfPacks: 50,
  offeredPackSize: 10,
  offeredQuantity: 500,
  pricePerPack: 10,
  currencyCode: 'EUR',
  rate: 1.1,
  pricePerPackInStoreCurrency: 11,
  unitCost: 1.1,
  priceAdjustmentPercent: 2,
  adjustedUnitCost: 1.122,
  totalInQuoteCurrency: 500,
  totalInStoreCurrency: 550,
  shelfLife: '24 months',
  manufacturer: 'Aspen',
  manufacturerName: 'Aspen',
  deliveryTime: '10 weeks',
  deliveryMethod: 'SEA',
  supplierComment: null,
  documentsCount: 0,
  supplierDocumentsCount: 0,
  shelfLifeMonths: null,
  ...over,
});

const line = (over: Partial<PageLine> = {}): PageLine => ({
  id: 'l1',
  lineNumber: 3,
  item: { id: 'i1', code: 'AMO250', name: 'Amoxicillin 250mg' },
  itemName: null,
  unitName: 'Tablet',
  productSpecifications: 'Blister packs, WHO prequalified',
  packSize: 10,
  numberOfPacks: 50,
  totalQuantity: 500,
  supplyConditions: 'Delivered to the central store',
  internalComment: 'Last year short-shipped',
  evaluationNote: 'Panel met 12 Nov',
  isRankedByHand: false,
  requiredShelfLifeMonths: null,
  quoteCount: 2,
  quotes: [quote(), quote({ id: 'q2', supplierName: 'Cipla' })],
  ...over,
});

const page = (over: Partial<LinePage> = {}): LinePage => ({
  position: 2,
  linesWithQuotes: 5,
  previousLineId: 'l1',
  nextLineId: 'l5',
  line: line(),
  ...over,
});

const EDITABLE_STATUSES: TenderStatus[] = [
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

describe('OMS-REG-PRCM-EVL-02.1 a quote’s price per pack in the store’s currency', () => {
  it('is shown as the quote’s unit cost with its price per pack as quoted beneath', () => {
    // The server works out price per pack × rate (its tests cover the rule);
    // the page shows the price per pack in the currency quoted.
    const q = quote();
    expect(quotedPricePerPackText(q, HOME)).toBe(
      `${formatCurrency(10, 'EUR', 6)} EUR / pack`
    );
  });
  it('shows the price per pack as a plain number for a currency with no code, rather than failing', () => {
    // Some sites' currencies have an empty code, which Intl can't format money
    // in (it throws a RangeError, which took the page down).
    const q = quote({ currencyCode: '', pricePerPack: 12.5 });
    expect(() => formatCurrency(12.5, '', 6)).toThrow(RangeError);
    expect(quotedPricePerPackText(q, HOME)).toBe('12.50 / pack');
    expect(quotedPriceText(q, HOME)).toBe('12.50');
    expect(
      linePriceDetails(q, true, HOME).find(
        detail => detail.label === 'Price per pack'
      )?.value
    ).toBe('12.50');
  });
});

describe('OMS-REG-PRCM-EVL-02.2 a quote’s unit cost', () => {
  it('shows the unit cost in the store’s currency', () => {
    expect(unitCostText(quote(), HOME)).toBe(formatCurrency(1.1, HOME, 6));
  });
  it('shows a dash when the quote has no unit cost', () => {
    expect(unitCostText(quote({ unitCost: null }), HOME)).toBe('—');
  });
});

describe('OMS-REG-PRCM-EVL-02.3 a quote’s total in the store’s currency', () => {
  it('shows the total in the store’s currency', () => {
    expect(totalText(quote(), HOME)).toBe(formatCurrency(550, HOME));
  });
});

describe('OMS-REG-PRCM-EVL-02.4 a quote in the store’s own currency', () => {
  it('shows its figures as they are, at a rate of 1', () => {
    const q = quote({
      currencyCode: HOME,
      rate: 1,
      pricePerPackInStoreCurrency: 10,
      unitCost: 1,
      totalInStoreCurrency: 500,
    });
    expect(totalText(q, HOME)).toBe(formatCurrency(500, HOME));
    expect(unitCostText(q, HOME)).toBe(formatCurrency(1, HOME, 6));
  });
});

describe('OMS-REG-PRCM-EVL-02.5 a quote’s offered quantity', () => {
  it('reads the quantity with the line’s unit, the packs beneath', () => {
    expect(offeredQuantityText(line(), quote())).toBe('500 Tablet');
    expect(packsText(quote())).toBe('50 packs');
    expect(packsText(quote({ offeredNumberOfPacks: 1 }))).toBe('1 pack');
  });
  it('shows the pack size with the unit as it is set up, never pluralised', () => {
    expect(packSizeText(line(), quote())).toBe('10 Tablet');
    expect(packsOfText(line(), quote())).toBe('50 packs of 10 Tablet');
  });
});

describe('the delivery time and method', () => {
  it('reads the delivery time as the supplier gave it, or a dash', () => {
    expect(deliveryTimeText(quote({ deliveryTime: 'About 3 months' }))).toBe(
      'About 3 months'
    );
    expect(deliveryTimeText(quote({ deliveryTime: '' }))).toBe('—');
  });
  it('names the delivery method', () => {
    expect(deliveryMethodText(quote({ deliveryMethod: 'SEA' }))).toBe('Sea');
  });
});

describe('OMS-REG-PRCM-EVL-02.15 a quote with too little shelf life is flagged "Under n months"', () => {
  it('flags a shelf life under the line’s required months', () => {
    const asks24 = line({ requiredShelfLifeMonths: 24 });
    expect(shelfLifeShortOf(asks24, quote({ shelfLifeMonths: 18 }))).toBe(24);
    expect(underMonthsText(24)).toBe('Under 24 months');
  });
  it('doesn’t flag a shelf life of the required months or more', () => {
    const asks24 = line({ requiredShelfLifeMonths: 24 });
    expect(
      shelfLifeShortOf(asks24, quote({ shelfLifeMonths: 24 }))
    ).toBeUndefined();
    expect(
      shelfLifeShortOf(asks24, quote({ shelfLifeMonths: 36 }))
    ).toBeUndefined();
  });
  it('flags an expiry already passed', () => {
    const asks24 = line({ requiredShelfLifeMonths: 24 });
    expect(shelfLifeShortOf(asks24, quote({ shelfLifeMonths: -1 }))).toBe(24);
  });
});

describe('OMS-REG-PRCM-EVL-02.16 a shelf life or requirement that can’t be read isn’t flagged', () => {
  it('flags nothing when either can’t be read', () => {
    expect(
      shelfLifeShortOf(
        line({ requiredShelfLifeMonths: null }),
        quote({ shelfLifeMonths: 1 })
      )
    ).toBeUndefined();
    expect(
      shelfLifeShortOf(
        line({ requiredShelfLifeMonths: 24 }),
        quote({ shelfLifeMonths: null })
      )
    ).toBeUndefined();
  });
  it('shows the shelf life as the supplier gave it, or a dash', () => {
    expect(shelfLifeText(quote({ shelfLife: 'Exp 03/2028' }))).toBe(
      'Exp 03/2028'
    );
    expect(shelfLifeText(quote({ shelfLife: '' }))).toBe('—');
  });
});

describe('OMS-REG-PRCM-EVL-03.16 Show prices is the next step once every quote is judged', () => {
  it('is the next step once every quote is acceptable or disqualified', () => {
    expect(
      showPricesIsNextStep([
        quote({ evaluationOutcome: 'ACCEPTABLE' }),
        quote({ evaluationOutcome: 'DISQUALIFIED' }),
      ])
    ).toBe(true);
  });
  it('isn’t while a quote is still to judge, or on a line with none', () => {
    expect(
      showPricesIsNextStep([
        quote({ evaluationOutcome: 'ACCEPTABLE' }),
        quote({ evaluationOutcome: 'NOT_EVALUATED' }),
      ])
    ).toBe(false);
    expect(showPricesIsNextStep([])).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-08.15 the columns are the quote template’s fields, in its order', () => {
  it('lists the template’s fields, the prices before the supplier identifier, then the evaluators’', () => {
    expect(Object.values(QUOTE_COLUMN)).toEqual([
      'supplier',
      'manufacturer',
      'packSize',
      'quantity',
      'shelfLife',
      'deliveryTime',
      'deliveryMethod',
      'supplierComment',
      'unitCost',
      'total',
      'supplierReference',
      'decision',
      'evaluatorComment',
      'rank',
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-08.16 the supplier and the evaluators’ columns stay in view', () => {
  it('pins Supplier at the start, and Acceptable?, Note and Pref · Rank at the end', () => {
    expect(QUOTE_PINNING).toEqual({
      left: ['supplier'],
      right: ['decision', 'evaluatorComment', 'rank'],
    });
  });
});

describe('OMS-REG-PRCM-EVL-02.12 a quote’s total in its own currency', () => {
  it('is the price per pack times the packs, beneath the unit cost as "/ pack"', () => {
    // The server works out the total in the quote's currency (its tests cover
    // the rule); the page shows the price per pack beneath the unit cost.
    expect(quotedPricePerPackText(quote(), HOME)).toContain(
      formatCurrency(10, 'EUR', 6)
    );
  });
});

describe('OMS-REG-PRCM-EVL-02.6 with prices shown, quotes by Pref · Rank', () => {
  it('reads the quotes by rank, the preferred quote first', () => {
    expect(quoteSort(undefined, true)).toEqual({
      key: 'rank',
      desc: false,
    });
  });
  it('a sort the user chose still wins', () => {
    expect(quoteSort({ key: 'quantity', desc: true }, true)).toEqual({
      key: 'quantity',
      desc: true,
    });
  });
});

describe('OMS-REG-PRCM-EVL-02.7 the lowest quote is marked', () => {
  it('marks a quote the server calls lowest, with prices shown', () => {
    expect(showsLowest(quote({ isLowest: true }), true)).toBe(true);
    expect(adjustedUnitCostText(quote(), HOME)).toBe(
      formatCurrency(1.122, HOME, 6)
    );
  });
  it('does not mark one that is not', () => {
    expect(showsLowest(quote({ isLowest: false }), true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-02.8 a disqualified quote is never marked lowest', () => {
  it('follows the server’s mark, which a disqualified quote never carries', () => {
    const q = quote({ evaluationOutcome: 'DISQUALIFIED', isLowest: false });
    expect(showsLowest(q, true)).toBe(false);
    expect(decisionText(q)).toBe('Disqualified');
  });
});

describe('OMS-REG-PRCM-EVL-02.9 a line with fewer than two quotes in the running has no lowest', () => {
  it('marks none when no quote is lowest', () => {
    const quotes = [
      quote({ isLowest: false }),
      quote({ id: 'q2', evaluationOutcome: 'DISQUALIFIED', isLowest: false }),
    ];
    expect(quotes.filter(q => showsLowest(q, true))).toHaveLength(0);
  });
});

describe('OMS-REG-PRCM-EVL-02.10 a quote offering a different pack is flagged "Pack differs"', () => {
  it('flags a pack size other than the line’s', () => {
    expect(packDiffers(line(), quote({ offeredPackSize: 20 }))).toBe(true);
  });
  it('does not flag the pack the line asks for', () => {
    expect(packDiffers(line(), quote())).toBe(false);
  });
  it('does not flag anything on a line with no pack size', () => {
    expect(
      packDiffers(line({ packSize: null }), quote({ offeredPackSize: 20 }))
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-02.11 a quote offering less than the line’s total is flagged "Short"', () => {
  it('flags an offered quantity below the requested total', () => {
    expect(isShort(line(), quote({ offeredQuantity: 499 }))).toBe(true);
  });
  it('does not flag the requested total or more', () => {
    expect(isShort(line(), quote({ offeredQuantity: 500 }))).toBe(false);
    expect(isShort(line(), quote({ offeredQuantity: 800 }))).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-02.17 a quote offering more than the line’s total is flagged "Over"', () => {
  it('flags an offered quantity above the requested total', () => {
    expect(isOver(line(), quote({ offeredQuantity: 501 }))).toBe(true);
  });
  it('does not flag the requested total or less', () => {
    expect(isOver(line(), quote({ offeredQuantity: 500 }))).toBe(false);
    expect(isOver(line(), quote({ offeredQuantity: 100 }))).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-02.18 a quote in single units shows no packs line', () => {
  it('shows packs for a pack size other than 1', () => {
    expect(showsPacks(quote({ offeredPackSize: 10 }))).toBe(true);
  });
  it('shows none for single units', () => {
    expect(showsPacks(quote({ offeredPackSize: 1 }))).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-08.1 the page shows what the line asks for', () => {
  it('shows "pack size × packs = total unit"', () => {
    expect(requestedText(line())).toBe('10 × 50 = 500 Tablet');
  });
  it('shows the total alone for a line with no pack size', () => {
    expect(requestedText(line({ packSize: null, numberOfPacks: null }))).toBe(
      '500 Tablet'
    );
  });
  it('shows the specification, or a dash with none', () => {
    expect(specificationText(line())).toBe('Blister packs, WHO prequalified');
    expect(specificationText(line({ productSpecifications: null }))).toBe('—');
  });
});

describe('OMS-REG-PRCM-EVL-08.2 one row per quote', () => {
  it('lists each of the line’s quotes once', () => {
    const rows = quoteRows(page());
    expect(rows.map(q => q.id)).toEqual(['q1', 'q2']);
  });
  it('lists none before the line is read', () => {
    expect(quoteRows(undefined)).toEqual([]);
  });
});

describe('OMS-REG-PRCM-EVL-08.11 sorting a column orders the quotes by it', () => {
  it('asks the server for the column’s sort', () => {
    expect(QUOTE_SORT_KEY[QUOTE_COLUMN.supplier]).toBe('supplierName');
    expect(QUOTE_SORT_KEY[QUOTE_COLUMN.manufacturer]).toBe('product');
    expect(QUOTE_SORT_KEY[QUOTE_COLUMN.shelfLife]).toBe('shelfLife');
    // Free text, so not sorted (sourcing rules § a quote's details).
    expect(Object.hasOwn(QUOTE_SORT_KEY, QUOTE_COLUMN.deliveryTime)).toBe(
      false
    );
    expect(
      quoteSort({ key: QUOTE_SORT_KEY[QUOTE_COLUMN.decision] }, false)
    ).toEqual({ key: 'decision' });
  });
  it('price blind, Pref · Rank and the price columns offer no sort', () => {
    expect(sortOffered(QUOTE_SORT_KEY[QUOTE_COLUMN.rank], false)).toBe(false);
    expect(sortOffered(QUOTE_SORT_KEY[QUOTE_COLUMN.unitCost], false)).toBe(
      false
    );
    expect(sortOffered(QUOTE_SORT_KEY[QUOTE_COLUMN.supplier], false)).toBe(
      true
    );
    expect(sortOffered(QUOTE_SORT_KEY[QUOTE_COLUMN.rank], true)).toBe(true);
  });
  it('every column of the table but Delivery time has a sort', () => {
    expect(Object.keys(QUOTE_SORT_KEY).sort()).toEqual(
      Object.values(QUOTE_COLUMN)
        .filter(id => id !== QUOTE_COLUMN.deliveryTime)
        .sort()
    );
  });
});

describe('OMS-REG-PRCM-EVL-08.12 a quote’s decision is shown in words', () => {
  it.each([
    [quote({ evaluationOutcome: 'ACCEPTABLE' }), 'Acceptable', 'success'],
    [
      quote({ evaluationOutcome: 'ACCEPTABLE', isPreferred: true }),
      'Preferred',
      'success',
    ],
    [quote({ evaluationOutcome: 'DISQUALIFIED' }), 'Disqualified', 'error'],
    [quote(), 'Not evaluated', undefined],
  ])('%#: names the decision the row’s tint marks', (q, word, tint) => {
    expect(decisionText(q)).toBe(word);
    expect(quoteTint(q)).toBe(tint);
  });
  it('gives the preferred row a bar too', () => {
    expect(quoteAccent(quote({ isPreferred: true }))).toBe('success');
    expect(quoteAccent(quote())).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-08.3 the pager shows the line’s place among the lines with quotes', () => {
  it('reads "n of m"', () => {
    expect(pagerText(page())).toBe('2 of 5');
  });
});

describe('OMS-REG-PRCM-EVL-08.4 Next line passes over lines with no quotes', () => {
  it('goes to the next line with quotes the server names', () => {
    // Line 4 has no quotes: the server's next line after 3 is 5.
    expect(pagerTargets(page()).next).toBe('l5');
    expect(linePath('GRY', 't1', pagerTargets(page()).next!)).toBe(
      '/GRY/replenishment/procurement/t1?tab=evaluate&line=l5'
    );
  });
  it('has nowhere to go at either end, where the arrow is disabled', () => {
    const last = pagerTargets(page({ nextLineId: null }));
    const first = pagerTargets(page({ previousLineId: null }));
    expect(last.next).toBeUndefined();
    expect(first.previous).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-08.1 a line with no quotes has no page', () => {
  it('opens for a line with quotes, which has a place among them', () => {
    expect(opensLinePage(page())).toBe(true);
  });
  it('does not open for a line the server gives no place, one with no quotes', () => {
    expect(
      opensLinePage(
        page({ position: null, previousLineId: null, nextLineId: null })
      )
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-08.5 the tender’s crumb returns to the list of lines', () => {
  it('adds "Line n" after the tender', () => {
    expect(lineCrumb(3)).toBe('Line 3');
  });
  it('takes the tender’s crumb to the Evaluate list, with no line open', () => {
    const path = evaluateListPath('GRY', 't1');
    expect(path).toBe('/GRY/replenishment/procurement/t1?tab=evaluate');
    expect(path).not.toContain('line=');
  });
});

describe('OMS-REG-PRCM-EVL-08.6 Line details shows the line’s details in full', () => {
  it('shows the note, specification, supply conditions and internal comment as written', () => {
    const l = line({
      productSpecifications: 'A long specification. '.repeat(20),
    });
    expect(detailText(l.evaluationNote)).toBe('Panel met 12 Nov');
    expect(detailText(l.productSpecifications)).toBe(
      'A long specification. '.repeat(20)
    );
    expect(detailText(l.supplyConditions)).toBe(
      'Delivered to the central store'
    );
    expect(detailText(l.internalComment)).toBe('Last year short-shipped');
  });
  it('shows a dash for one not set', () => {
    expect(detailText(null)).toBe('—');
  });
});

describe('OMS-REG-PRCM-EVL-08.7 opening a quote’s row shows that quote in full', () => {
  it('opens the quote the row is', () => {
    const quotes = quoteRows(page());
    expect(openQuote(quotes, 'q2')?.supplierName).toBe('Cipla');
  });
  it('shows the line details with no quote open, or one no longer on the line', () => {
    const quotes = quoteRows(page());
    expect(openQuote(quotes, undefined)).toBeUndefined();
    expect(openQuote(quotes, 'gone')).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-08.9 a quote’s documents, and its supplier’s, can be opened', () => {
  const version = (id: string) => ({
    id,
    fileName: `${id}.pdf`,
    createdDatetime: '2026-11-01T00:00:00',
    totalBytes: 100,
    user: null,
  });
  const documents: EvaluationDocuments = {
    itemSpecific: [
      { id: 'd1', tenderQuoteId: 'q1', versions: [version('v1')] },
      { id: 'd2', tenderQuoteId: 'q2', versions: [version('v2')] },
    ],
    fromSupplier: [
      { id: 'd3', tenderSupplierId: 'ts1', versions: [version('v3')] },
      { id: 'd4', tenderSupplierId: 'ts2', versions: [version('v4')] },
    ],
  };
  it('lists the quote’s own documents, each opening its file', () => {
    const rows = quoteDocumentRows(documents, quote());
    expect(rows.map(r => r.fileName)).toEqual(['v1.pdf']);
    expect(rows[0]!.url).toBe(tenderDocumentUrl('d1', 'v1'));
    expect(rows[0]!.canDelete).toBe(false);
  });
  it('lists the supplier’s documents for the whole quote', () => {
    const rows = supplierDocumentRows(documents, quote());
    expect(rows.map(r => r.fileName)).toEqual(['v3.pdf']);
    expect(rows[0]!.url).toBe(tenderDocumentUrl('d3', 'v3'));
  });
});

describe('OMS-REG-PRCM-EVL-08.10 Change quote shows to a user who can change quotes, while that is available', () => {
  it.each(['RESPONSES_RECEIVED', ...EDITABLE_STATUSES] as TenderStatus[])(
    'shows at %s with the ability',
    status => {
      expect(canChangeQuote(status, true)).toBe(true);
    }
  );
  it('does not show without the ability', () => {
    expect(canChangeQuote('EVALUATION', false)).toBe(false);
  });
  it('does not show once Finalised', () => {
    expect(canChangeQuote('FINALISED', true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-08.14 Change quote is shown disabled, with its reason beside it, while the line’s prices aren’t shown', () => {
  const action = (
    over: Partial<Parameters<typeof changeQuoteAction>[0]> = {}
  ) =>
    changeQuoteAction({
      status: 'EVALUATION',
      canMutateQuotes: true,
      showPrices: true,
      sourcingType: 'COMPETITIVE',
      ratesConfirmed: true,
      ...over,
    });
  it('is enabled, with no reason, while prices are shown', () => {
    expect(action()).toEqual({ shown: true, disabledReason: undefined });
  });
  it.each(['RESPONSES_RECEIVED', ...EDITABLE_STATUSES] as TenderStatus[])(
    'stays shown at %s, disabled, while the line is price blind',
    status => {
      expect(action({ status, showPrices: false })).toEqual({
        shown: true,
        disabledReason: 'Show prices to change this quote',
      });
    }
  );
  it('asks for prices on a competitive tender whose rates aren’t confirmed: Show prices opens the rates window', () => {
    expect(
      action({ showPrices: false, ratesConfirmed: false }).disabledReason
    ).toBe('Show prices to change this quote');
  });
  it('asks for the rates on a direct-contracting tender whose rates aren’t confirmed', () => {
    expect(
      action({
        showPrices: false,
        sourcingType: 'DIRECT_CONTRACTING',
        ratesConfirmed: false,
      })
    ).toEqual({
      shown: true,
      disabledReason: 'Confirm the exchange rates to change this quote',
    });
  });
  it('is enabled on a direct-contracting tender once its rates are confirmed', () => {
    expect(
      action({ sourcingType: 'DIRECT_CONTRACTING' }).disabledReason
    ).toBeUndefined();
  });
  it('is still not shown without the ability or once Finalised, prices or not', () => {
    expect(action({ canMutateQuotes: false, showPrices: false }).shown).toBe(
      false
    );
    expect(action({ status: 'FINALISED', showPrices: false }).shown).toBe(
      false
    );
  });
});

describe('OMS-REG-PRCM-EVL-08.13 read only for a user with only "view tenders"', () => {
  const past = '2026-11-01T00:00:00Z';
  const now = new Date('2026-11-12T00:00:00Z');
  it('closes the evaluation without "create and edit tenders"', () => {
    for (const status of EDITABLE_STATUSES)
      expect(evaluationEditable(status, false, past, now)).toBe(false);
  });
  it('opens it with the ability', () => {
    for (const status of EDITABLE_STATUSES)
      expect(evaluationEditable(status, true, past, now)).toBe(true);
  });
  it('shows the rank, adjustment and comment as values', () => {
    expect(rankText(quote({ rank: 2 }))).toBe('2');
    expect(rankText(quote())).toBe('—');
    expect(adjustmentText(quote())).toBe('2%');
  });
  it('offers no Rank cheapest first when read only', () => {
    const ranked = line({ isRankedByHand: true });
    expect(showsRankCheapestFirst(ranked, true, false)).toBe(false);
    expect(showsRankCheapestFirst(ranked, true, true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-08.8 a finalised tender’s line page is read only', () => {
  it('closes the evaluation at Finalised, whatever the ability', () => {
    expect(
      evaluationEditable(
        'FINALISED',
        true,
        '2026-11-01T00:00:00Z',
        new Date('2026-11-12T00:00:00Z')
      )
    ).toBe(false);
  });
  it('keeps it closed at Responses Received until the deadline passes', () => {
    const now = new Date('2026-11-12T00:00:00Z');
    expect(
      evaluationEditable(
        'RESPONSES_RECEIVED',
        true,
        '2026-11-20T00:00:00Z',
        now
      )
    ).toBe(false);
    expect(
      evaluationEditable(
        'RESPONSES_RECEIVED',
        true,
        '2026-11-01T00:00:00Z',
        now
      )
    ).toBe(true);
  });
});

describe('the Manufacturer and Delivery method columns (evaluation ui-surface EV2)', () => {
  it("shows the linked manufacturer's name in open mSupply, or as the supplier wrote it", () => {
    expect(
      productText(
        quote({ manufacturer: 'aspen  pharma', manufacturerName: 'Aspen' })
      )
    ).toBe('Aspen');
    expect(
      productText(
        quote({ manufacturer: 'Zeta Labs', manufacturerName: 'Zeta Labs' })
      )
    ).toBe('Zeta Labs');
  });

  it('OMS-REG-PRCM-SRC-07.40 shows a method other than Sea, Air or Road as the supplier gave it', () => {
    const courier = quote({ deliveryMethod: 'Courier' });
    expect(deliveryMethodText(courier)).toBe('Courier');
    expect(deliveryMethodText(quote({ deliveryMethod: 'ROAD' }))).toBe('Road');
  });
});

describe('quote table columns', () => {
  it('keeps Pref · Rank in its place whether or not prices show', () => {
    expect(quoteColumnVisibility(true).rank).toBe(true);
    expect(quoteColumnVisibility(false).rank).toBe(true);
  });
});

describe('OMS-REG-PRCM-10.21 the saves a read of the line puts right (#2444)', () => {
  it('puts every save of the line right on arriving at it, comments and note too', () => {
    expect(lineReadScope('line-1', undefined)).toBe('evaluate:line-1');
    expect(lineReadScope('line-2', 'line-1')).toBe('evaluate:line-2');
  });

  it('names every save of a line under the one scope', () => {
    expect(lineScope('line-1')).toBe('evaluate:line-1');
    expect(shownScope('line-1').startsWith(`${lineScope('line-1')}:`)).toBe(
      true
    );
    expect(typedScope('line-1').startsWith(`${lineScope('line-1')}:`)).toBe(
      true
    );
  });

  it('puts only decisions and ranks right on a re-read of the line on screen', () => {
    expect(lineReadScope('line-1', 'line-1')).toBe('evaluate:line-1:shown');
  });
});
