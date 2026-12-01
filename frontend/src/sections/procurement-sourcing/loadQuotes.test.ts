import { describe, expect, it, vi } from 'vitest';
import { localisedDateTime } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import type { TenderStatus } from './invitedSuppliers';
import {
  canConfirmLoad,
  canLoadQuotes,
  inLineOrder,
  keepsCheck,
  loadAnswer,
  loadedFromLine,
  loadQuotesBody,
  loadQuotesUrl,
  loadRefusal,
  loadReview,
  pickRefusal,
  problemText,
  QUOTE_FILE_ACCEPT,
  QUOTE_FILE_MAX_BYTES,
  quotesLocked,
  quotesWaitForDeadline,
  quotesTabFocus,
  refusedRowText,
  rereadsQuotes,
  sendQuotesFile,
  settleLoad,
  type QuoteFromFile,
  type QuotesFileCheck,
  type RefusedQuoteRow,
} from './loadQuotes';

// Loading a supplier's quotes (spec/procurement/sourcing ui-surface SR3 ›
// Quotes, rules § loading quotes). The tests run in node, so `t` and
// `tPlural` answer with the key and the values they were given, such as
// `key(4|no price)`, which shows what a message names; the English words are
// checked in the catalogue.

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
  tPlural: (key: string, count: number, values?: Record<string, unknown>) =>
    `${key}(${[count, ...Object.values(values ?? {})].join('|')})`,
}));

const en = commonEn as Record<string, string>;

const ALL: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];
const ABLE = { mutate: true, changeQuotes: true };

const quote = (extra: Partial<QuoteFromFile> = {}): QuoteFromFile => ({
  rowNumber: 8,
  tenderLineId: 'line-1',
  lineNumber: 1,
  itemCode: 'AMX500',
  itemName: 'Amoxicillin 500mg',
  supplierReference: null,
  offeredNumberOfPacks: 100,
  offeredPackSize: 10,
  pricePerPack: 2.5,
  currencyId: 'usd',
  currencyCode: 'USD',
  shelfLife: '24 months',
  deliveryTime: '12 weeks',
  manufacturer: 'Acme',
  manufacturerId: 'manufacturer-acme',
  deliveryMethod: 'SEA',
  supplierComment: null,
  ...extra,
});

const check = (extra: Partial<QuotesFileCheck> = {}): QuotesFileCheck => ({
  fileName: 'T12-SUP01 quote template.xlsx',
  quotes: [quote()],
  refusedRows: [],
  newManufacturers: [],
  ambiguousManufacturers: [],
  replacedQuoteCount: 0,
  quotesLoadedDatetime: null,
  ...extra,
});

const refused = (
  lineNumber: number | null,
  problems: RefusedQuoteRow['problems']
): RefusedQuoteRow => ({ rowNumber: 11, lineNumber, problems });

// ── When ─────────────────────────────────────────────────────────────────────

describe('OMS-REG-PRCM-SRC-07.2 before the tender is marked as sent, the window says quotes can be loaded once it is', () => {
  it('locks loading in Planning and Confirmed only', () => {
    expect(ALL.filter(quotesLocked)).toEqual(['PLANNING', 'CONFIRMED']);
  });

  it('offers no upload area while locked, whatever the abilities', () => {
    expect(canLoadQuotes('PLANNING', 0, ABLE)).toBe(false);
    expect(canLoadQuotes('CONFIRMED', 0, ABLE)).toBe(false);
  });

  it('says what unlocks loading', () => {
    expect(en['tender.sourcing.quotes-before-sent']).toBe(
      'Quotes can be loaded once the tender is marked as sent to suppliers.'
    );
  });
});

describe('loading is open from Advertised to Negotiation & Award', () => {
  it('offers the upload area for a supplier with no quotes', () => {
    expect(ALL.filter(status => canLoadQuotes(status, 0, ABLE))).toEqual([
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
    ]);
  });

  it('needs the "create and edit tenders" ability', () => {
    expect(
      canLoadQuotes('ADVERTISED', 0, { mutate: false, changeQuotes: true })
    ).toBe(false);
  });

  it('sends the file through the returned template route', () => {
    const url = loadQuotesUrl('store 1', 'ts-1', {
      dryRun: false,
      timezoneOffset: 12,
    });
    expect(
      url.startsWith('/tender_returned_quote_template/store%201/ts-1?')
    ).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-07.25 a CSV saved from the template loads as the Excel template does', () => {
  const accepted = () => QUOTE_FILE_ACCEPT.split(',');

  it('takes the Excel template and a CSV saved from it', () => {
    expect(accepted()).toContain('.xlsx');
    expect(accepted()).toContain('.csv');
  });

  it('sends a CSV exactly as it sends the Excel template', async () => {
    const sent: { url: string; body: FormData }[] = [];
    const fetcher = vi.fn(
      async (url: string | URL | Request, init?: RequestInit) => {
        sent.push({ url: String(url), body: init?.body as FormData });
        return new Response(JSON.stringify(check()), { status: 200 });
      }
    ) as unknown as typeof fetch;
    const send = (file: File) =>
      sendQuotesFile(
        loadQuotesUrl('s', 'ts-1', { dryRun: true, timezoneOffset: 0 }),
        loadQuotesBody(file),
        fetcher
      );
    const excel = await send(
      new File(['x'], 'T12-SUP01 quote template.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );
    const csv = await send(
      new File(['x'], 'T12-SUP01 quote template.csv', { type: 'text/csv' })
    );
    expect(csv).toEqual(excel);
    expect(sent[1]?.url).toBe(sent[0]?.url);
    expect([...(sent[1]?.body.keys() ?? [])]).toEqual(['file']);
    expect((sent[1]?.body.get('file') as File).name).toBe(
      'T12-SUP01 quote template.csv'
    );
  });
});

// ── Reading the file ────────────────────────────────────────────────────────

describe('OMS-REG-PRCM-SRC-07.3 loading a filled-in template adds a quote for each filled-in row', () => {
  it('offers to load every row that can be loaded', () => {
    const review = loadReview(
      check({ quotes: [quote(), quote({ rowNumber: 9, lineNumber: 2 })] }),
      'Acme Pharma'
    );
    expect(review.quotes).toHaveLength(2);
    expect(review.loadLabel).toBe('tender.sourcing.load-n-quotes(2)');
  });

  it('reads the load as the quotes kept', () => {
    const answer = loadAnswer(true, 200, {
      ...check(),
      quoteIds: ['q-1'],
      tenderStatus: 'RESPONSES_RECEIVED',
    });
    expect(answer.kind).toBe('loaded');
  });
});

describe("OMS-REG-PRCM-SRC-07.4 a row with none of the supplier's columns filled in is left out and not reported", () => {
  it('reports only the rows the check refuses, so an empty row says nothing', () => {
    // Three tender lines, one quoted and two left blank: the check holds one
    // quote and no refused row.
    const review = loadReview(check(), 'Acme Pharma');
    expect(review.leftOut).toBeUndefined();
    expect(review.refusedRows).toEqual([]);
  });
});

describe('OMS-REG-PRCM-SRC-07.5 a row with a required detail missing is reported with its line number and reason', () => {
  it('names the line and the missing detail', () => {
    expect(
      refusedRowText(
        refused(4, [{ kind: 'MISSING', column: 'PRICE_PER_PACK' }])
      )
    ).toBe('tender.sourcing.row-reason(4|tender.sourcing.row-reason-no-price)');
    expect(en['tender.sourcing.row-reason']).toBe('Line {{line}}: {{reason}}');
    expect(en['tender.sourcing.row-reason-no-price']).toBe('no price per pack');
  });

  it('has a reason for every required detail', () => {
    const required = [
      'OFFERED_NUMBER_OF_PACKS',
      'OFFERED_PACK_SIZE',
      'PRICE_PER_PACK',
      'CURRENCY',
      'SHELF_LIFE',
      'DELIVERY_TIME',
      'MANUFACTURER',
      'DELIVERY_METHOD',
    ];
    for (const column of required) {
      const key = problemText({ kind: 'MISSING', column });
      expect(key).toMatch(/^tender\.sourcing\.row-reason-no-/);
      expect(en[key], key).toBeTruthy();
    }
  });

  it('lists every reason a row has', () => {
    expect(
      refusedRowText(
        refused(2, [
          { kind: 'MISSING', column: 'MANUFACTURER' },
          { kind: 'MISSING', column: 'SHELF_LIFE' },
        ])
      )
    ).toBe(
      'tender.sourcing.row-reason(2|tender.sourcing.row-reason-no-manufacturer; tender.sourcing.row-reason-no-shelf-life)'
    );
  });

  it('shows the rows left out before anything is kept', () => {
    const review = loadReview(
      check({
        refusedRows: [
          refused(4, [{ kind: 'MISSING', column: 'PRICE_PER_PACK' }]),
        ],
      }),
      'Acme Pharma'
    );
    expect(review.leftOut).toBe('tender.sourcing.rows-left-out(1)');
    expect(review.refusedRows).toEqual([
      'tender.sourcing.row-reason(4|tender.sourcing.row-reason-no-price)',
    ]);
  });
});

describe("OMS-REG-PRCM-SRC-07.6 a row whose currency is not one of open mSupply's is not loaded", () => {
  it('says the currency is not in open mSupply', () => {
    expect(problemText({ kind: 'UNKNOWN_CURRENCY', value: 'XYZ' })).toBe(
      'tender.sourcing.row-reason-unknown-currency(XYZ)'
    );
    expect(en['tender.sourcing.row-reason-unknown-currency']).toBe(
      'the currency {{value}} is not one of the currencies in open mSupply'
    );
  });
});

describe("OMS-REG-PRCM-SRC-07.7 a row whose line identifier is not one of the tender's lines is not loaded", () => {
  it('says the row is not a line of this tender', () => {
    expect(
      refusedRowText(refused(9, [{ kind: 'UNKNOWN_LINE', value: 'other' }]))
    ).toBe(
      'tender.sourcing.row-reason(9|tender.sourcing.row-reason-unknown-line)'
    );
  });

  it('names a row with no line number by its row in the file', () => {
    expect(
      refusedRowText(refused(null, [{ kind: 'UNKNOWN_LINE', value: null }]))
    ).toBe(
      'tender.sourcing.row-reason-file-row(11|tender.sourcing.row-reason-unknown-line)'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.23 a row offering 0 packs, a pack size of 0 or a price of 0 is not loaded', () => {
  it('says the detail must be more than 0', () => {
    expect(
      problemText({ kind: 'NOT_MORE_THAN_ZERO', column: 'PRICE_PER_PACK' })
    ).toBe(
      'tender.sourcing.row-reason-not-more-than-zero(label.price-per-pack)'
    );
    expect(
      problemText({ kind: 'NOT_MORE_THAN_ZERO', column: 'OFFERED_PACK_SIZE' })
    ).toBe('tender.sourcing.row-reason-not-more-than-zero(label.pack-size)');
    expect(
      problemText({
        kind: 'NOT_MORE_THAN_ZERO',
        column: 'OFFERED_NUMBER_OF_PACKS',
      })
    ).toBe(
      'tender.sourcing.row-reason-not-more-than-zero(label.number-of-packs)'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.40 a delivery method other than Sea, Air or Road loads as the supplier wrote it', () => {
  it('offers to load a row with another method, as written', () => {
    const review = loadReview(
      check({ quotes: [quote({ deliveryMethod: 'Courier' })] }),
      'Acme Pharma'
    );
    expect(review.refusedRows).toEqual([]);
    expect(review.quotes.map(q => q.deliveryMethod)).toEqual(['Courier']);
  });
});

describe('OMS-REG-PRCM-SRC-07.39 the delivery time loads as the supplier wrote it', () => {
  it('offers to load the delivery time as text', () => {
    const review = loadReview(
      check({ quotes: [quote({ deliveryTime: 'About 3 months' })] }),
      'Acme Pharma'
    );
    expect(review.quotes.map(q => q.deliveryTime)).toEqual(['About 3 months']);
  });

  it('says when it is missing', () => {
    expect(problemText({ kind: 'MISSING', column: 'DELIVERY_TIME' })).toBe(
      'tender.sourcing.row-reason-no-delivery-time'
    );
    expect(en['tender.sourcing.row-reason-no-delivery-time']).toBe(
      'no delivery time'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.33 a row whose line identifier and line number are for different tender lines is not loaded', () => {
  it('says the line number and identifier disagree, under the row’s line', () => {
    expect(
      refusedRowText(
        refused(4, [
          { kind: 'LINE_MISMATCH', lineId: 'line-2', lineNumber: '4' },
        ])
      )
    ).toBe(
      'tender.sourcing.row-reason(4|tender.sourcing.row-reason-line-mismatch)'
    );
    expect(en['tender.sourcing.row-reason-line-mismatch']).toBe(
      'Line# and Internal Line ID are for different lines'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.8 when some rows cannot be loaded, the rest are loaded', () => {
  it('offers to load the rows that can be, beside the rows left out', () => {
    const partial = check({
      quotes: [quote(), quote({ rowNumber: 10, lineNumber: 3 })],
      refusedRows: [
        refused(2, [{ kind: 'MISSING', column: 'PRICE_PER_PACK' }]),
      ],
    });
    expect(loadReview(partial, 'Acme Pharma').loadLabel).toBe(
      'tender.sourcing.load-n-quotes(2)'
    );
    expect(canConfirmLoad(partial, '', false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-07.9 a file with no row that can be loaded is rejected', () => {
  it('says the file has no rows for the supplier, with each refused row', () => {
    const answer = loadAnswer(false, 400, {
      error: 'NO_LOADABLE_ROWS',
      refusedRows: [refused(1, [{ kind: 'UNKNOWN_CURRENCY', value: 'XYZ' }])],
    });
    expect(answer).toMatchObject({ kind: 'refused', code: 'NO_LOADABLE_ROWS' });
    if (answer.kind !== 'refused') return;
    const shown = loadRefusal(answer, 'blank.xlsx', 'Acme Pharma');
    expect(shown.severity).toBe('error');
    expect(shown.message).toBe(
      'tender.sourcing.file-no-rows(blank.xlsx|Acme Pharma)'
    );
    expect(shown.refusedRows).toEqual([
      'tender.sourcing.row-reason(1|tender.sourcing.row-reason-unknown-currency(XYZ))',
    ]);
  });

  it('never offers to load a check with nothing to load', () => {
    expect(canConfirmLoad(check({ quotes: [] }), '', false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-07.22 two filled-in rows for the same tender line load as two quotes', () => {
  it("keeps both rows, in the file's order under the line", () => {
    const second = quote({ rowNumber: 12, manufacturer: 'Beta' });
    const first = quote({ rowNumber: 8, manufacturer: 'Acme' });
    const other = quote({ rowNumber: 9, lineNumber: 2, manufacturer: 'Gamma' });
    const review = loadReview(
      check({ quotes: [other, second, first] }),
      'Acme Pharma'
    );
    expect(review.quotes.map(q => q.manufacturer)).toEqual([
      'Acme',
      'Beta',
      'Gamma',
    ]);
    expect(review.loadLabel).toBe('tender.sourcing.load-n-quotes(3)');
  });
});

describe('OMS-REG-PRCM-01.12 an invited supplier can have two quotes for the same tender line', () => {
  it('lists two quotes for one line as two rows', () => {
    const rows = inLineOrder([
      quote({ rowNumber: 8 }),
      quote({ rowNumber: 9, offeredPackSize: 20 }),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.lineNumber)).toEqual([1, 1]);
  });
});

// ── The right supplier and tender ───────────────────────────────────────────

const refusal = (error: string) => {
  const answer = loadAnswer(false, 400, { error });
  if (answer.kind !== 'refused' && answer.kind !== 'failed')
    throw new Error('expected a refusal');
  return loadRefusal(answer, 'file.xlsx', 'Acme Pharma');
};

describe("OMS-REG-PRCM-SRC-07.10 loading another invited supplier's template is rejected", () => {
  it('says whose template to upload instead', () => {
    expect(refusal('TEMPLATE_OF_ANOTHER_SUPPLIER')).toEqual({
      severity: 'error',
      message: 'tender.sourcing.file-other-supplier(file.xlsx|Acme Pharma)',
      refusedRows: [],
    });
    expect(en['tender.sourcing.file-other-supplier']).toBe(
      '{{file}} is the quote template for another supplier. Upload the one downloaded for {{supplier}}.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.11 loading a template of another tender is rejected', () => {
  it('says the file is not a quote template for this tender', () => {
    expect(refusal('TEMPLATE_OF_ANOTHER_TENDER').message).toBe(
      'tender.sourcing.file-not-template(file.xlsx|Acme Pharma)'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.12 loading a file that is not a quote template is rejected', () => {
  it('says a spreadsheet that is not a template is not one', () => {
    expect(refusal('NOT_A_QUOTE_TEMPLATE').message).toBe(
      'tender.sourcing.file-not-template(file.xlsx|Acme Pharma)'
    );
  });

  it('says a file that cannot be read could not be read', () => {
    expect(refusal('FILE_UNREADABLE').message).toBe(
      'tender.sourcing.file-unreadable(file.xlsx|Acme Pharma)'
    );
  });

  it('shows anything else the route answers as an error', () => {
    const answer = loadAnswer(false, 500, { error: 'INTERNAL_ERROR' });
    expect(answer).toEqual({ kind: 'failed', message: 'INTERNAL_ERROR' });
  });
});

describe('OMS-REG-PRCM-SRC-07.34 loading a template whose headings or identifiers have been moved is rejected', () => {
  it('reads the refusal', () => {
    expect(
      loadAnswer(false, 400, { error: 'TEMPLATE_LAYOUT_CHANGED' })
    ).toEqual({
      kind: 'refused',
      code: 'TEMPLATE_LAYOUT_CHANGED',
      refusedRows: [],
    });
  });

  it('says the columns have been changed, and to copy the quotes into a new template', () => {
    expect(refusal('TEMPLATE_LAYOUT_CHANGED')).toEqual({
      severity: 'error',
      message: 'tender.sourcing.file-layout-changed(file.xlsx|Acme Pharma)',
      refusedRows: [],
    });
    expect(en['tender.sourcing.file-layout-changed']).toBe(
      'The columns in {{file}} have been changed. Download a new quote template and copy the quotes into it.'
    );
  });

  it('drops the check, since the file is not what was checked', () => {
    expect(
      keepsCheck(loadAnswer(false, 400, { error: 'TEMPLATE_LAYOUT_CHANGED' }))
    ).toBe(false);
  });
});

// ── Manufacturers ───────────────────────────────────────────────────────────

describe("OMS-REG-PRCM-SRC-07.38 before any quote is kept, the check lists each manufacturer the file names that open mSupply doesn't have", () => {
  it('lists the new manufacturers in the order the check gives them', () => {
    const review = loadReview(
      check({
        quotes: [
          quote({ manufacturer: 'Zeta Pharma', manufacturerId: null }),
          quote({
            rowNumber: 9,
            manufacturer: 'Beta Labs',
            manufacturerId: null,
          }),
        ],
        newManufacturers: ['Zeta Pharma', 'Beta Labs'],
      }),
      'Acme Pharma'
    );
    expect(review.newManufacturers).toEqual({
      heading: 'tender.sourcing.new-manufacturers',
      names: ['Zeta Pharma', 'Beta Labs'],
    });
    expect(en['tender.sourcing.new-manufacturers']).toBe(
      'New manufacturers, loaded as written:'
    );
  });

  it('keeps a name with a comma in it as one name', () => {
    const review = loadReview(
      check({ newManufacturers: ['Acorus, UK', 'Maker'] }),
      'Acme Pharma'
    );
    expect(review.newManufacturers?.names).toEqual(['Acorus, UK', 'Maker']);
  });

  it('says nothing when open mSupply has every manufacturer the file names', () => {
    expect(loadReview(check(), 'Acme Pharma').newManufacturers).toBeUndefined();
  });

  it('offers to load those quotes with the manufacturer as written', () => {
    const review = loadReview(
      check({
        quotes: [quote({ manufacturer: 'Zeta Pharma', manufacturerId: null })],
        newManufacturers: ['Zeta Pharma'],
      }),
      'Acme Pharma'
    );
    expect(review.quotes.map(q => q.manufacturer)).toEqual(['Zeta Pharma']);
    expect(review.loadLabel).toBe('tender.sourcing.load-n-quotes(1)');
  });

  it('reads a check without the list as an unexpected answer', () => {
    const withoutList: Partial<QuotesFileCheck> = check();
    delete withoutList.newManufacturers;
    expect(loadAnswer(true, 200, withoutList).kind).toBe('failed');
  });
});

describe("OMS-REG-PRCM-SRC-07.42 before any quote is kept, the check lists apart each manufacturer the file names that matches more than one of open mSupply's", () => {
  it('lists them apart from the new manufacturers', () => {
    const review = loadReview(
      check({
        quotes: [
          quote({ manufacturer: 'Pfizer', manufacturerId: null }),
          quote({
            rowNumber: 9,
            manufacturer: 'Zeta Pharma',
            manufacturerId: null,
          }),
        ],
        newManufacturers: ['Zeta Pharma'],
        ambiguousManufacturers: ['Pfizer'],
      }),
      'Acme Pharma'
    );
    expect(review.newManufacturers?.names).toEqual(['Zeta Pharma']);
    expect(review.ambiguousManufacturers).toEqual({
      heading: 'tender.sourcing.ambiguous-manufacturers',
      names: ['Pfizer'],
    });
    expect(en['tender.sourcing.ambiguous-manufacturers']).toBe(
      'Manufacturers that match more than one in open mSupply, loaded with no link:'
    );
  });

  it('says nothing when no name matches more than one', () => {
    expect(
      loadReview(check(), 'Acme Pharma').ambiguousManufacturers
    ).toBeUndefined();
  });

  it('reads a check without the list as an unexpected answer', () => {
    const withoutList: Partial<QuotesFileCheck> = check();
    delete withoutList.ambiguousManufacturers;
    expect(loadAnswer(true, 200, withoutList).kind).toBe('failed');
  });
});

// ── Before and after ────────────────────────────────────────────────────────

describe('OMS-REG-PRCM-SRC-07.13 before any quote is kept, the window shows how many will load and each row that cannot', () => {
  it('checks the file first, as a dry run', () => {
    const url = loadQuotesUrl('s', 'ts-1', { dryRun: true, timezoneOffset: 0 });
    expect(new URL(url, 'http://x').searchParams.get('dryRun')).toBe('true');
  });

  it('reads the dry run as a check, not a load', () => {
    expect(loadAnswer(true, 200, check()).kind).toBe('checked');
  });

  it('says how many quotes match this tender and supplier', () => {
    expect(loadReview(check(), 'Acme Pharma').matched).toBe(
      'tender.sourcing.check-matched(1|T12-SUP01 quote template.xlsx|Acme Pharma)'
    );
    expect(en['tender.sourcing.check-matched_other']).toBe(
      '{{file}}: {{count}} quotes, matched to this tender and to {{supplier}}.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.14 cancelling the check keeps no quote', () => {
  it('sends only the dry run until Load is pressed', async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response(JSON.stringify(check()), { status: 200 });
    }) as unknown as typeof fetch;
    const file = new File(['x'], 'T12-SUP01 quote template.xlsx');
    const answer = await sendQuotesFile(
      loadQuotesUrl('s', 'ts-1', { dryRun: true, timezoneOffset: 0 }),
      loadQuotesBody(file),
      fetcher
    );
    expect(answer.kind).toBe('checked');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('dryRun=true');
  });

  it('a load without dryRun is the only request that keeps quotes', () => {
    const url = loadQuotesUrl('s', 'ts-1', {
      dryRun: false,
      timezoneOffset: 0,
    });
    expect(new URL(url, 'http://x').searchParams.has('dryRun')).toBe(false);
  });
});

describe("OMS-REG-PRCM-SRC-07.17 loading gives the supplier today's date responded when it has none", () => {
  it('sends the user\'s offset, so "today" is the user\'s day', () => {
    const url = loadQuotesUrl('s', 'ts-1', {
      dryRun: false,
      timezoneOffset: -5,
    });
    expect(new URL(url, 'http://x').searchParams.get('timezoneOffset')).toBe(
      '-5'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.18 loading leaves a date responded the supplier has unchanged', () => {
  it('sends only the file and a reason, never a date responded', () => {
    const body = loadQuotesBody(new File(['x'], 'a.xlsx'), 'Corrected prices');
    expect([...body.keys()]).toEqual(['file', 'reason']);
    expect([...loadQuotesBody(new File(['x'], 'a.xlsx')).keys()]).toEqual([
      'file',
    ]);
  });
});

describe('OMS-REG-PRCM-SRC-07.19 the window shows the file the quotes were loaded from, and when', () => {
  it('reads "From file, loaded date and time"', () => {
    const at = '2027-03-10T09:30:00Z';
    expect(
      loadedFromLine({
        quotesFileName: 'T12-SUP01 quote template.xlsx',
        quotesLoadedDatetime: at,
      })
    ).toBe(
      `tender.sourcing.loaded-from(T12-SUP01 quote template.xlsx|${localisedDateTime(at)})`
    );
    expect(en['tender.sourcing.loaded-from']).toBe(
      'From {{file}}, loaded {{datetime}}.'
    );
  });

  it('shows nothing before quotes are loaded', () => {
    expect(
      loadedFromLine({ quotesFileName: null, quotesLoadedDatetime: null })
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-SRC-07.21 loading adds a "supplier\'s quotes loaded" entry to the log', () => {
  it('names the entry on the Log tab', () => {
    expect(en['log.tender-quotes-loaded']).toBe("Supplier's quotes loaded");
  });
});

// The status move on a load is the server's (wp12's route). The window
// follows it by re-reading the tender after every load (SupplierWindow's
// onQuotesLoaded → the Source tab's page refetch), so these tests cover what
// the window offers and that it tells a load from a check.

describe('OMS-REG-PRCM-02.7 loading quotes for the first time on an advertised tender moves it to Responses Received', () => {
  it('reads the first load as quotes kept, so the window re-reads the tender', () => {
    const answer = loadAnswer(true, 200, {
      ...check(),
      quoteIds: ['q-1'],
      tenderStatus: 'RESPONSES_RECEIVED',
    });
    expect(answer.kind).toBe('loaded');
  });

  it('offers the first load on an advertised tender', () => {
    expect(canLoadQuotes('ADVERTISED', 0, ABLE)).toBe(true);
  });
});

describe('OMS-REG-PRCM-02.11 loading more quotes on a tender in Evaluation leaves it in Evaluation', () => {
  it('offers loading in Evaluation, to a supplier with or without quotes', () => {
    expect(canLoadQuotes('EVALUATION', 0, ABLE)).toBe(true);
    expect(canLoadQuotes('EVALUATION', 3, ABLE)).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-07.16 loading for a second supplier in Responses Received leaves it there', () => {
  it('offers loading to a second supplier with no quotes', () => {
    expect(canLoadQuotes('RESPONSES_RECEIVED', 0, ABLE)).toBe(true);
  });
});

describe('OMS-REG-PRCM-01.13 a new quote is not evaluated', () => {
  it('lets freshly loaded quotes be replaced, which evaluated ones never are', () => {
    // Replacing is refused only while a quote has been evaluated; quotes just
    // loaded haven't, so the check offers to replace them with a reason.
    const again = check({ replacedQuoteCount: 1 });
    expect(canConfirmLoad(again, 'Supplier sent corrected prices', false)).toBe(
      true
    );
    expect(refusal('QUOTES_ALREADY_EVALUATED').severity).toBe('warning');
  });
});

// ── Replacing ───────────────────────────────────────────────────────────────

describe("replacing a supplier's quotes asks for a reason and is refused once any is evaluated", () => {
  it('offers the upload area over quotes only with "change suppliers\' quotes"', () => {
    expect(canLoadQuotes('RESPONSES_RECEIVED', 3, ABLE)).toBe(true);
    expect(
      canLoadQuotes('RESPONSES_RECEIVED', 3, {
        mutate: true,
        changeQuotes: false,
      })
    ).toBe(false);
  });

  it('says how many quotes the load replaces, and needs a reason', () => {
    const replace = check({ replacedQuoteCount: 3 });
    expect(loadReview(replace, 'Acme Pharma').replaces).toBe(
      'tender.sourcing.replaces(3)'
    );
    expect(canConfirmLoad(replace, '', false)).toBe(false);
    expect(canConfirmLoad(replace, '   ', false)).toBe(false);
    expect(canConfirmLoad(replace, 'Corrected prices', false)).toBe(true);
  });

  it('sends the reason with the load', () => {
    const body = loadQuotesBody(new File(['x'], 'a.xlsx'), ' Corrected ');
    expect(body.get('reason')).toBe('Corrected');
  });

  it('sends back when the check found the quotes loaded, as it found it', () => {
    const at = '2027-03-10T09:30:00.123456789';
    const body = loadQuotesBody(new File(['x'], 'a.xlsx'), 'Corrected', at);
    expect(body.get('quotesLoadedDatetime')).toBe(at);
    expect(
      loadQuotesBody(new File(['x'], 'a.xlsx'), undefined, null).has(
        'quotesLoadedDatetime'
      )
    ).toBe(false);
  });

  it('reads when the check found the quotes loaded', () => {
    const at = '2027-03-10T09:30:00.123456789';
    const answer = loadAnswer(true, 200, check({ quotesLoadedDatetime: at }));
    expect(answer.kind === 'checked' && answer.check.quotesLoadedDatetime).toBe(
      at
    );
  });

  it('says evaluated quotes cannot be replaced, offering only Cancel', () => {
    expect(refusal('QUOTES_ALREADY_EVALUATED')).toEqual({
      severity: 'warning',
      message: 'tender.sourcing.cannot-replace-evaluated',
      refusedRows: [],
    });
  });

  it('never loads twice at once', () => {
    expect(canConfirmLoad(check(), '', true)).toBe(false);
  });

  it('closes loading at Finalised', () => {
    expect(canLoadQuotes('FINALISED', 0, ABLE)).toBe(false);
  });
});

// ── When a load goes wrong ──────────────────────────────────────────────────

describe('a load that fails keeps the check and the reason, to try again', () => {
  it('keeps the check when the load failed or never reached the route', () => {
    expect(
      keepsCheck(loadAnswer(false, 500, { error: 'INTERNAL_ERROR' }))
    ).toBe(true);
    expect(keepsCheck({ kind: 'failed', message: 'Failed to fetch' })).toBe(
      true
    );
  });

  it('drops the check when the route refuses what was checked', () => {
    expect(
      keepsCheck(loadAnswer(false, 400, { error: 'QUOTES_ALREADY_EVALUATED' }))
    ).toBe(false);
    expect(
      keepsCheck(loadAnswer(false, 400, { error: 'REPLACE_REASON_REQUIRED' }))
    ).toBe(false);
    expect(
      keepsCheck(
        loadAnswer(false, 400, { error: 'QUOTES_CHANGED_SINCE_CHECK' })
      )
    ).toBe(false);
    expect(keepsCheck(loadAnswer(true, 200, check()))).toBe(false);
  });
});

describe('an upload after the session has ended asks the user to sign in again', () => {
  it('reads a 401 as signed out, not as a failure to show', () => {
    expect(loadAnswer(false, 401, { error: 'NOT_AUTHENTICATED' })).toEqual({
      kind: 'signedOut',
    });
    expect(loadAnswer(false, 401, undefined)).toEqual({ kind: 'signedOut' });
  });

  it('keeps the check, so the load can be tried once signed in', () => {
    expect(keepsCheck({ kind: 'signedOut' })).toBe(true);
  });
});

describe('every refusal the route answers is said in words', () => {
  it('says the tender has been finalised', () => {
    expect(refusal('TENDER_IS_FINALISED').message).toBe(
      'tender.sourcing.load-refused-finalised'
    );
  });

  it('OMS-REG-PRCM-SRC-07.29 says quotes were loaded since the check, naming the file and supplier', () => {
    for (const code of [
      'QUOTES_CHANGED_SINCE_CHECK',
      'REPLACE_REASON_REQUIRED',
    ])
      expect(refusal(code).message).toBe(
        'tender.sourcing.load-refused-quotes-changed(file.xlsx|Acme Pharma)'
      );
  });

  it('says the supplier is no longer invited', () => {
    expect(refusal('TENDER_SUPPLIER_NOT_FOUND').message).toBe(
      'tender.sourcing.load-refused-supplier-removed(file.xlsx|Acme Pharma)'
    );
  });

  it('says the user may not load quotes', () => {
    expect(refusal('FORBIDDEN').message).toBe(
      'error.permission-denied.generic'
    );
  });

  it('names the size limit for a file too large', () => {
    expect(refusal('FILE_TOO_LARGE').message).toBe(
      'error.file-exceeds-size-limit(file.xlsx|50.0 MB)'
    );
  });

  it('leaves no route code raw', () => {
    for (const code of [
      'TENDER_IS_FINALISED',
      'QUOTES_CHANGED_SINCE_CHECK',
      'REPLACE_REASON_REQUIRED',
      'TENDER_SUPPLIER_NOT_FOUND',
      'FORBIDDEN',
      'FILE_TOO_LARGE',
    ])
      expect(refusal(code).message).not.toContain('error.an-error-occurred');
  });

  it('has the English for each new message', () => {
    expect(en['tender.sourcing.load-refused-finalised']).toBe(
      'The tender has been finalised, so quotes can no longer be loaded.'
    );
    expect(en['tender.sourcing.load-refused-quotes-changed']).toContain(
      '{{supplier}}'
    );
    expect(en['tender.sourcing.load-refused-supplier-removed']).toContain(
      '{{supplier}}'
    );
  });
});

describe('the upload area turns away a file too large before sending it', () => {
  it("holds the route's own limit", () => {
    expect(QUOTE_FILE_MAX_BYTES).toBe(50 * 1024 * 1024);
  });

  it('says the limit for a file too large, and unreadable for any other', () => {
    const file = new File(['x'], 'big.xlsx');
    expect(pickRefusal({ file, reason: 'size' }).message).toBe(
      'error.file-exceeds-size-limit(big.xlsx|50.0 MB)'
    );
    expect(
      pickRefusal({ file: new File(['x'], 'a.pdf'), reason: 'type' }).message
    ).toBe('tender.sourcing.file-unreadable(a.pdf)');
  });
});

// ── Keyboard focus ──────────────────────────────────────────────────────────

describe('each step of loading leaves keyboard focus on the next step', () => {
  it('moves into the check once it shows: Load, or the reason while one is needed', () => {
    expect(
      quotesTabFocus({ check: check(), reason: '', uploadShown: false })
    ).toBe('confirm');
    const replace = check({ replacedQuoteCount: 2 });
    expect(
      quotesTabFocus({ check: replace, reason: '', uploadShown: false })
    ).toBe('reason');
    expect(
      quotesTabFocus({
        check: replace,
        reason: 'Corrected',
        uploadShown: false,
      })
    ).toBe('confirm');
  });

  it('moves to the only button a warning offers', () => {
    expect(
      quotesTabFocus({
        reason: '',
        refusal: refusal('QUOTES_ALREADY_EVALUATED'),
        uploadShown: false,
      })
    ).toBe('dismiss');
  });

  it('returns to Browse files after Cancel, a load or a refused file', () => {
    expect(quotesTabFocus({ reason: '', uploadShown: true })).toBe('upload');
    expect(
      quotesTabFocus({
        reason: '',
        refusal: refusal('TEMPLATE_OF_ANOTHER_SUPPLIER'),
        uploadShown: true,
      })
    ).toBe('upload');
  });

  it('falls back to the tab itself when there is no upload area', () => {
    expect(quotesTabFocus({ reason: '', uploadShown: false })).toBe('tab');
  });

  it("names the check's Cancel apart from the window's", () => {
    expect(en['tender.sourcing.cancel-loading']).toBe('Cancel loading');
    expect(en['tender.sourcing.cancel-loading']).not.toBe(en['button.cancel']);
  });
});

// A load refused because quotes were loaded since the file was checked (from
// another window) reads the supplier's quotes again, so the window shows what
// choosing the file again will replace.
describe('OMS-REG-PRCM-SRC-07.29 a load refused as loaded since the check reads the quotes again', () => {
  it('reads the quotes again after the loaded-since-check refusal', () => {
    expect(
      rereadsQuotes(
        loadAnswer(false, 400, { error: 'QUOTES_CHANGED_SINCE_CHECK' })
      )
    ).toBe(true);
  });

  it('leaves the quotes as read after any other answer', () => {
    expect(
      rereadsQuotes(
        loadAnswer(false, 400, { error: 'QUOTES_ALREADY_EVALUATED' })
      )
    ).toBe(false);
    expect(rereadsQuotes({ kind: 'failed', message: 'Failed to fetch' })).toBe(
      false
    );
  });

  // The window's own steps after a load, recorded in order.
  const settled = (answer: ReturnType<typeof loadAnswer>) => {
    const steps: string[] = [];
    settleLoad(answer, 'quotes.xlsx', {
      reset: () => steps.push('reset'),
      refuse: (_, fileName) => steps.push(`refuse ${fileName}`),
      reread: () => steps.push('reread'),
    });
    return steps;
  };

  it('the window shows the refusal and reads the quotes again', () => {
    expect(
      settled(loadAnswer(false, 400, { error: 'QUOTES_CHANGED_SINCE_CHECK' }))
    ).toEqual(['reset', 'refuse quotes.xlsx', 'reread']);
  });

  it('the window reads the quotes again after a load, and not after another refusal or a failure', () => {
    expect(settled(loadAnswer(true, 200, check()))).toEqual([
      'reset',
      'reread',
    ]);
    expect(
      settled(loadAnswer(false, 400, { error: 'QUOTES_ALREADY_EVALUATED' }))
    ).toEqual(['reset', 'refuse quotes.xlsx']);
    expect(settled({ kind: 'failed', message: 'Failed to fetch' })).toEqual([
      'refuse quotes.xlsx',
    ]);
  });
});

describe('OMS-REG-PRCM-SRC-07.31 while Advertised, a supplier’s quotes are uploaded only after the response deadline', () => {
  const now = new Date('2027-03-01T00:00:00Z');

  it('waits for the deadline at Advertised, and says when', () => {
    expect(
      quotesWaitForDeadline('ADVERTISED', '2027-03-02T10:00:00Z', now)
    ).toBe('2027-03-02T10:00:00Z');
    expect(en['tender.sourcing.quotes-after-deadline']).toBe(
      "Load this supplier's quotes here after the deadline, {{datetime}}."
    );
  });

  it('opens the upload once the deadline has passed, and after Advertised', () => {
    expect(
      quotesWaitForDeadline('ADVERTISED', '2027-02-28T10:00:00Z', now)
    ).toBeUndefined();
    expect(
      quotesWaitForDeadline('RESPONSES_RECEIVED', '2027-03-02T10:00:00Z', now)
    ).toBeUndefined();
  });
});
