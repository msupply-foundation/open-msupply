import { describe, expect, it, vi } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import { describeChange } from '@/domain/activityLog/changeDetails';
import type { TenderStatus } from './invitedSuppliers';
import {
  canConfirmLoad,
  canLoadQuotes,
  loadAnswer,
  loadQuotesBody,
  loadRefusal,
  loadReview,
  type QuoteFromFile,
  type QuotesFileCheck,
} from './loadQuotes';

// Replacing a supplier's quotes by loading its template again
// (spec/procurement/sourcing ui-surface SR3 › Quotes, rules § changing a
// supplier's quotes): the check says how many quotes the load replaces and
// asks for a reason; evaluated quotes can't be replaced; without "change
// suppliers' quotes" there is no upload area over quotes. `t` and `tPlural`
// answer with the key and the values they were given.

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
  tPlural: (key: string, count: number, values?: Record<string, unknown>) =>
    `${key}(${[count, ...Object.values(values ?? {})].join('|')})`,
}));

const en = commonEn as Record<string, string>;

const OPEN: TenderStatus[] = [
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
];

const fromFile = (lineNumber: number): QuoteFromFile => ({
  rowNumber: 7 + lineNumber,
  tenderLineId: `line-${lineNumber}`,
  lineNumber,
  itemCode: `ITEM${lineNumber}`,
  itemName: `Item ${lineNumber}`,
  supplierReference: null,
  offeredNumberOfPacks: 100,
  offeredPackSize: 10,
  pricePerPack: 2.5,
  currencyId: 'usd',
  currencyCode: 'USD',
  shelfLife: '24 months',
  manufacturer: 'Acme',
  brandName: null,
  countryOfOrigin: null,
  manufacturerLeadTimeWeeks: 4,
  deliveryTimeWeeks: 2,
  deliveryMethod: 'SEA',
  leadTimeComment: null,
  supplierComment: null,
});

// A revised template's check against a supplier that already has 3 quotes.
const revised = (): QuotesFileCheck => ({
  fileName: 'T12-SUP01 quote template (revised).xlsx',
  quotes: [fromFile(1), fromFile(2)],
  refusedRows: [],
  replacedQuoteCount: 3,
  quotesLoadedDatetime: null,
});

describe('OMS-REG-PRCM-SRC-08.8 loading a template for an invited supplier with quotes replaces all of its quotes', () => {
  it('says the load replaces every quote already there', () => {
    expect(loadReview(revised(), 'Acme Pharma').replaces).toBe(
      'tender.sourcing.replaces(3)'
    );
    expect(en['tender.sourcing.replaces_other']).toBe(
      'Loading replaces the {{count}} quotes already here.'
    );
  });

  it('offers to load the revised quotes in their place', () => {
    const review = loadReview(revised(), 'Acme Pharma');
    expect(review.quotes.map(quote => quote.lineNumber)).toEqual([1, 2]);
    expect(review.loadLabel).toBe('tender.sourcing.load-n-quotes(2)');
  });

  it('keeps the upload area over loaded quotes from Advertised to Negotiation & Award', () => {
    expect(
      OPEN.every(status =>
        canLoadQuotes(status, 3, { mutate: true, changeQuotes: true })
      )
    ).toBe(true);
  });
});

describe("OMS-REG-PRCM-SRC-08.9 replacing a supplier's quotes without a reason is rejected", () => {
  it('asks for the reason, and keeps Load off until it is given', () => {
    expect(canConfirmLoad(revised(), '', false)).toBe(false);
    expect(canConfirmLoad(revised(), '  ', false)).toBe(false);
    expect(canConfirmLoad(revised(), 'Revised prices', false)).toBe(true);
    expect(en['tender.sourcing.reason-for-replacing']).toBe(
      'Reason for replacing'
    );
  });

  it('needs no reason for a first load, which replaces nothing', () => {
    expect(
      canConfirmLoad({ ...revised(), replacedQuoteCount: 0 }, '', false)
    ).toBe(true);
  });

  it("shows the route's refusal of a load without a reason", () => {
    const answer = loadAnswer(false, 400, {
      error: 'REPLACE_REASON_REQUIRED',
    });
    expect(answer).toEqual({
      kind: 'refused',
      code: 'REPLACE_REASON_REQUIRED',
      refusedRows: [],
    });
    if (answer.kind === 'refused')
      expect(loadRefusal(answer, 'revised.xlsx', 'Acme Pharma').severity).toBe(
        'error'
      );
  });
});

describe('OMS-REG-PRCM-SRC-08.10 replacing a supplier\'s quotes without "change suppliers\' quotes" is rejected', () => {
  it('offers no upload area over quotes without the ability', () => {
    expect(
      OPEN.some(status =>
        canLoadQuotes(status, 3, { mutate: true, changeQuotes: false })
      )
    ).toBe(false);
  });

  it("shows the route's refusal as permission denied", () => {
    expect(
      loadRefusal(
        { kind: 'refused', code: 'FORBIDDEN', refusedRows: [] },
        'revised.xlsx',
        'Acme Pharma'
      ).message
    ).toBe('error.permission-denied.generic');
  });
});

describe("OMS-REG-PRCM-SRC-08.11 replacing a supplier's quotes while any is marked acceptable or disqualified is rejected", () => {
  it('says evaluated quotes cannot be replaced, as a warning offering only Cancel', () => {
    const answer = loadAnswer(false, 409, {
      error: 'QUOTES_ALREADY_EVALUATED',
    });
    expect(answer.kind).toBe('refused');
    if (answer.kind !== 'refused') return;
    expect(loadRefusal(answer, 'revised.xlsx', 'Acme Pharma')).toEqual({
      severity: 'warning',
      message: 'tender.sourcing.cannot-replace-evaluated',
      refusedRows: [],
    });
    expect(en['tender.sourcing.cannot-replace-evaluated']).toBe(
      'Some of these quotes have been evaluated, so they cannot be replaced. Change or delete them one at a time.'
    );
  });
});

describe("OMS-REG-PRCM-SRC-08.12 replacing a supplier's quotes succeeds while none is marked acceptable or disqualified", () => {
  it('loads the revised quotes once a reason is given', () => {
    expect(
      loadAnswer(true, 200, { ...revised(), quoteIds: ['q-4', 'q-5'] })
    ).toEqual({
      kind: 'loaded',
      check: { ...revised(), quoteIds: ['q-4', 'q-5'] },
    });
  });
});

describe('OMS-REG-PRCM-SRC-08.13 replacing adds a "quotes replaced" entry holding the file name, the reason and every detail of the replaced quotes', () => {
  it('sends the reason with the file, whose name the server keeps', () => {
    const file = new File(['x'], 'revised.xlsx');
    const body = loadQuotesBody(file, ' Revised prices ');
    expect(body.get('reason')).toBe('Revised prices');
    expect((body.get('file') as File).name).toBe('revised.xlsx');
  });

  it('shows the file name, the reason and the replaced quotes on the Log tab', () => {
    // The entry as the server writes it (tender_quote/load).
    const lines = describeChange(
      JSON.stringify({ quotes: [{ id: 'q-1', 'price-per-pack': 2.75 }] }),
      JSON.stringify({
        supplier: 'Acme Pharma',
        'file-name': 'revised.xlsx',
        'quote-count': 2,
        reason: 'Revised prices',
      })
    );
    expect(lines).toEqual(
      expect.arrayContaining([
        { key: 'file-name', kind: 'value', value: 'revised.xlsx' },
        { key: 'reason', kind: 'value', value: 'Revised prices' },
        {
          key: 'quotes',
          kind: 'removed',
          before: [{ id: 'q-1', 'price-per-pack': 2.75 }],
        },
      ])
    );
  });
});

describe('OMS-REG-PRCM-SRC-08.18 without "change suppliers\' quotes", a supplier with quotes has no upload area to replace them', () => {
  it('offers no upload area for a supplier with quotes', () => {
    expect(
      canLoadQuotes('EVALUATION', 1, { mutate: true, changeQuotes: false })
    ).toBe(false);
  });

  it('still offers the first load, which replaces nothing', () => {
    expect(
      canLoadQuotes('ADVERTISED', 0, { mutate: true, changeQuotes: false })
    ).toBe(true);
  });
});
