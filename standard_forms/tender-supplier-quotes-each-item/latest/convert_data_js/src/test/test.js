import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import manifest from '../../../report-manifest.json';

// Each line and quote is shaped as tenderEvaluationLines returns them, with the
// figures in the store's currency the server works out.
const line = (id, lineNumber, code, name, totalQuantity, quotes) => ({
  id,
  lineNumber,
  item: { code, name: `${name} (item)` },
  itemName: name,
  totalQuantity,
  quotes,
});

const quote = (id, supplierName, unitCost, overrides) => ({
  id,
  supplierName,
  evaluationOutcome: 'NOT_EVALUATED',
  // As the supplier wrote it, and as open mSupply names the manufacturer it
  // links to
  manufacturer: 'MAKER LTD.',
  manufacturerName: 'Maker Ltd',
  offeredPackSize: 100,
  offeredNumberOfPacks: 20,
  offeredQuantity: 2000,
  pricePerPack: unitCost * 100,
  currencyCode: 'NZD',
  pricePerPackInStoreCurrency: unitCost * 100,
  unitCost,
  totalInStoreCurrency: unitCost * 2000,
  deliveryTime: '12 weeks',
  shelfLife: '24 months',
  ...overrides,
});

// Lines out of line order; line 2 has no quotes
const lines = () => [
  line('line-3', 3, 'PCM500', 'Paracetamol 500mg tablets', 25000, [
    quote('q-3z', 'Zeta Pharma', 0.02),
  ]),
  line('line-1', 1, 'AMX500', 'Amoxicillin 500mg capsules', 2000, [
    quote('q-1z', 'Zeta Pharma', 0.05, {
      currencyCode: 'USD',
      pricePerPack: 3,
      pricePerPackInStoreCurrency: 5,
      // A price adjustment doesn't move it: this report is before any
      priceAdjustmentPercent: -50,
    }),
    quote('q-1a', 'Alpha Medical', 0.08),
    quote('q-1b', 'Beta Supplies', 0.04, { evaluationOutcome: 'DISQUALIFIED' }),
    // Disqualified, so it can't stop the cheapest of the others being marked
    quote('q-1c', 'Cardinal', null, {
      evaluationOutcome: 'DISQUALIFIED',
      currencyCode: 'GBP',
      pricePerPackInStoreCurrency: null,
      totalInStoreCurrency: null,
    }),
  ]),
  line('line-2', 2, 'ORS', 'Oral rehydration salts', 3000, []),
];

const rates = (confirmed = '2027-01-12T03:00:00+00:00') => ({
  exchangeRatesConfirmedDatetime: confirmed,
  nodes: [
    { rate: 1.6667, rateDate: '2027-01-10', quoteCount: 1, currency: { code: 'USD' } },
    { rate: 2.1, rateDate: '2027-01-09', quoteCount: 0, currency: { code: 'EUR' } },
  ],
});

const response = (overrides = {}) => ({
  arguments: { timezone: 'Pacific/Auckland' },
  data: {
    tender: {
      id: 'tender-1',
      number: 42,
      description: 'Essential medicines 2027',
      responseDeadlineDatetime: '2027-01-05T04:00:00+00:00',
    },
    tenderExchangeRates: rates(),
    tenderEvaluationLines: { lines: lines() },
    currencies: { nodes: [{ code: 'NZD' }] },
    ...overrides,
  },
});

const report = overrides => convert_data(response(overrides)).data.supplierQuotes;
const group = (lineNumber, overrides) =>
  report(overrides).groups.find(g => g.lineNumber === lineNumber);

describe("OMS-REG-PRCM-EVL-10.1: Supplier Quotes for Each Item is one of a tender's reports", () => {
  it('is a TENDER report reading the quotes through tenderEvaluationLines', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.code).toBe('tender-supplier-quotes-each-item');
    expect(manifest.name).toBe('Supplier Quotes for Each Item');
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).toMatch(/\btenderEvaluationLines\(storeId: \$storeId, tenderId: \$dataId\)/);
  });
});

describe("OMS-REG-PRCM-EVL-10.5: each line's quotes from the cheapest unit cost, before any price adjustment", () => {
  it('groups the quotes by line, in line-number order, headed by the line', () => {
    const groups = report().groups;
    expect(groups.map(g => g.lineNumber)).toEqual([1, 2, 3]);
    expect(groups[0]).toMatchObject({
      itemCode: 'AMX500',
      itemName: 'Amoxicillin 500mg capsules',
      requestedTotalText: '2,000',
    });
  });

  it('runs from the cheapest unit cost, whatever the price adjustment, a quote with no unit cost last', () => {
    expect(group(1).quotes.map(q => q.supplierName)).toEqual([
      'Beta Supplies',
      'Zeta Pharma',
      'Alpha Medical',
      'Cardinal',
    ]);
  });

  it('keeps quotes of the same unit cost in supplier-name order', () => {
    const tied = response();
    tied.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', 10, [
        quote('q-z', 'Zeta Pharma', 0.05),
        quote('q-a2', 'Alpha Medical', 0.05, { manufacturerName: 'Zed Labs' }),
        quote('q-a1', 'Alpha Medical', 0.05, { manufacturerName: 'Acme Labs' }),
      ]),
    ];
    const rows = convert_data(tied).data.supplierQuotes.groups[0].quotes;
    expect(rows.map(q => [q.supplierName, q.manufacturer])).toEqual([
      ['Alpha Medical', 'Acme Labs'],
      ['Alpha Medical', 'Zed Labs'],
      ['Zeta Pharma', 'Maker Ltd'],
    ]);
  });

  it('gives each row its offer, its price as quoted and in the store currency, and its times', () => {
    const zeta = group(1).quotes[1];
    expect(zeta).toEqual({
      supplierName: 'Zeta Pharma',
      manufacturer: 'Maker Ltd',
      offeredPackSizeText: '100',
      offeredNumberOfPacksText: '20',
      offeredQuantityText: '2,000',
      pricePerPackText: '3.00',
      currencyCode: 'USD',
      pricePerPackInStoreCurrencyText: '5.00',
      unitCostText: '0.05',
      totalInStoreCurrencyText: '100.00',
      deliveryTime: '12 weeks',
      shelfLife: '24 months',
      isCheapestAsQuoted: true,
    });
  });

  it('shows the manufacturer as open mSupply names it, or as the supplier wrote it when not linked', () => {
    const named = response();
    named.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', 10, [
        quote('q-a', 'Alpha Medical', 0.05),
        quote('q-b', 'Beta Supplies', 0.06, { manufacturer: 'Unlisted Labs', manufacturerName: 'Unlisted Labs' }),
      ]),
    ];
    const rows = convert_data(named).data.supplierQuotes.groups[0].quotes;
    expect(rows.map(q => q.manufacturer)).toEqual(['Maker Ltd', 'Unlisted Labs']);
  });

  it('shows the delivery time as the supplier gave it, and never orders by it', () => {
    const times = response();
    times.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', 10, [
        quote('q-a', 'Alpha Medical', 0.05, { deliveryTime: '12 weeks' }),
        quote('q-b', 'Beta Supplies', 0.06, { deliveryTime: '2 weeks' }),
        quote('q-c', 'Cardinal', 0.07, { deliveryTime: '' }),
      ]),
    ];
    const rows = convert_data(times).data.supplierQuotes.groups[0].quotes;
    expect(rows.map(q => [q.supplierName, q.deliveryTime])).toEqual([
      ['Alpha Medical', '12 weeks'],
      ['Beta Supplies', '2 weeks'],
      ['Cardinal', ''],
    ]);
  });

  it('names the store currency for the amounts in it', () => {
    expect(report().storeCurrencyCode).toBe('NZD');
  });
});

describe('OMS-REG-PRCM-EVL-10.15: the cheapest quote not disqualified is marked "Cheapest as quoted"', () => {
  it('marks the cheapest of the quotes that are not disqualified, not the disqualified cheaper one', () => {
    const marked = group(1)
      .quotes.filter(q => q.isCheapestAsQuoted)
      .map(q => q.supplierName);
    expect(marked).toEqual(['Zeta Pharma']);
  });

  it('marks none on a line with fewer than two quotes that are not disqualified', () => {
    expect(group(3).quotes.some(q => q.isCheapestAsQuoted)).toBe(false);
    const oneLeft = response();
    oneLeft.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', 10, [
        quote('q-a', 'Alpha Medical', 0.05),
        quote('q-b', 'Beta Supplies', 0.01, { evaluationOutcome: 'DISQUALIFIED' }),
      ]),
    ];
    const rows = convert_data(oneLeft).data.supplierQuotes.groups[0].quotes;
    expect(rows.some(q => q.isCheapestAsQuoted)).toBe(false);
  });

  it('marks a quote whose cost differs from the cheapest only in its last binary digit', () => {
    const near = response();
    near.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', 10, [
        quote('q-a', 'Alpha Medical', 0.1 + 0.2),
        quote('q-b', 'Beta Supplies', 0.3),
        quote('q-c', 'Cardinal', 0.31),
      ]),
    ];
    const rows = convert_data(near).data.supplierQuotes.groups[0].quotes;
    expect(rows.map(q => q.isCheapestAsQuoted)).toEqual([true, true, false]);
  });

  it('marks none when a quote that is not disqualified has no unit cost, as the server marks no lowest', () => {
    const uncosted = response();
    uncosted.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', 10, [
        quote('q-a', 'Alpha Medical', 0.05),
        quote('q-b', 'Beta Supplies', null),
        quote('q-c', 'Cardinal', 0.07),
      ]),
    ];
    const rows = convert_data(uncosted).data.supplierQuotes.groups[0].quotes;
    expect(rows.some(q => q.isCheapestAsQuoted)).toBe(false);
  });

  it('marks every quote that ties for the cheapest', () => {
    const tied = response();
    tied.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', 10, [
        quote('q-a', 'Alpha Medical', 0.05),
        quote('q-b', 'Beta Supplies', 0.05),
        quote('q-c', 'Cardinal', 0.07),
      ]),
    ];
    const rows = convert_data(tied).data.supplierQuotes.groups[0].quotes;
    expect(rows.map(q => q.isCheapestAsQuoted)).toEqual([true, true, false]);
  });
});

describe('OMS-REG-PRCM-EVL-10.6: the rates used, each with its date', () => {
  it('lists the rate of each currency the quotes are in, as "code rate (date)"', () => {
    expect(report().exchangeRates).toEqual({
      confirmedDatetime: '2027-01-12T03:00:00+00:00',
      rates: [{ currencyCode: 'USD', text: 'USD 1.6667 (10 Jan 2027)' }],
    });
  });

  it('heads the rates "Rates to currency"', () => {
    const header = readFileSync(join(__dirname, '../../../src/header.html'), 'utf8');
    expect(header).toContain('t(k="report.rates-to-currency", f="Rates to currency")');
    expect(header).toContain('t(k="report.rates-confirmed", f="Confirmed")');
  });

  it("starts with the tender's number, description and quote deadline", () => {
    expect(report()).toMatchObject({
      number: 42,
      description: 'Essential medicines 2027',
      responseDeadlineDatetime: '2027-01-05T04:00:00+00:00',
    });
  });
});

describe("OMS-REG-PRCM-EVL-10.13: a report printed before the rates are confirmed says they aren't", () => {
  it('has no confirmed time while the rates are not confirmed', () => {
    const unconfirmed = report({ tenderExchangeRates: rates(null) });
    expect(unconfirmed.exchangeRates.confirmedDatetime).toBeNull();
    expect(unconfirmed.exchangeRates.rates).toHaveLength(1);
  });

  it('says "Rates not confirmed" in its heading', () => {
    const header = readFileSync(join(__dirname, '../../../src/header.html'), 'utf8');
    expect(header).toMatch(/\{% else %\}\{\{ t\(k="report.rates-not-confirmed", f="Rates not confirmed"\) \}\}/);
  });
});

describe('OMS-REG-PRCM-EVL-10.5: a line with no quotes is listed, to read "No quotes received"', () => {
  it('lists line 2, which has no quotes, with no rows', () => {
    expect(group(2)).toMatchObject({ itemCode: 'ORS', quotes: [] });
  });

  it('leaves the raw data out, so only the groups can print', () => {
    const data = convert_data(response()).data;
    expect(data.tenderEvaluationLines).toBeUndefined();
    expect(data.tenderExchangeRates).toBeUndefined();
  });
});
