import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import manifest from '../../../report-manifest.json';
import argumentSchema from '../../../argument_schemas/arguments.json';
import argumentUi from '../../../argument_schemas/arguments_ui.json';

// Each line and quote is shaped as tenderEvaluationLines returns them.
const line = (id, lineNumber, code, name, quotes, overrides) => ({
  id,
  lineNumber,
  item: { code, name },
  itemName: name,
  unitName: 'capsule',
  packSize: 100,
  numberOfPacks: 20,
  totalQuantity: 2000,
  supplyConditions: null,
  evaluationNote: null,
  quotes,
  ...overrides,
});

const quote = (id, supplierName, evaluationOutcome, rank, overrides) => ({
  id,
  supplierName,
  // As the supplier wrote it, and as open mSupply names the manufacturer it
  // links to
  manufacturer: 'MAKER LTD.',
  manufacturerName: 'Maker Ltd',
  offeredPackSize: 100,
  offeredNumberOfPacks: 20,
  offeredQuantity: 2000,
  shelfLife: '24 months',
  deliveryTime: '12 weeks',
  pricePerPack: 4.5,
  currencyCode: 'USD',
  pricePerPackInStoreCurrency: 7.5,
  totalInStoreCurrency: 150,
  evaluationOutcome,
  isPreferred: false,
  rank,
  evaluatorComment: null,
  ...overrides,
});

// Line 1 has a quote of every outcome: two acceptable ones ranked against the
// supplier-name order, two not evaluated and two disqualified
const lines = () => [
  line('line-2', 2, 'ORS', 'Oral rehydration salts', []),
  line(
    'line-1',
    1,
    'AMX500',
    'Amoxicillin 500mg capsules',
    [
      quote('q-dz', 'Zulu Labs', 'DISQUALIFIED', null),
      quote('q-nz', 'Yankee Pharma', 'NOT_EVALUATED', null),
      quote('q-a2', 'Alpha Medical', 'ACCEPTABLE', 2, { evaluatorComment: 'Longer lead time' }),
      quote('q-da', 'Delta Supplies', 'DISQUALIFIED', null),
      quote('q-a1', 'Xray Health', 'ACCEPTABLE', 1, { isPreferred: true }),
      quote('q-nb', 'Bravo Ltd', 'NOT_EVALUATED', null),
    ],
    {
      supplyConditions: 'Cold chain',
      evaluationNote: 'Prefer the local supplier',
    }
  ),
];

const response = (args = {}, overrides = {}) => ({
  arguments: { timezone: 'Pacific/Auckland', ...args },
  data: {
    tender: {
      id: 'tender-1',
      number: 42,
      description: 'Essential medicines 2027',
      responseDeadlineDatetime: '2027-01-05T04:00:00+00:00',
    },
    tenderSuppliers: {
      nodes: [
        { id: 's1', dateResponded: '2026-12-20', counts: { quotes: 3 } },
        // Quotes loaded with no date responded: it responded
        { id: 's2', dateResponded: null, counts: { quotes: 2 } },
        { id: 's3', dateResponded: null, counts: { quotes: 0 } },
      ],
    },
    tenderExchangeRates: {
      exchangeRatesConfirmedDatetime: '2027-01-12T03:00:00+00:00',
      nodes: [{ rate: 1.6667, rateDate: '2027-01-10', quoteCount: 6, currency: { code: 'USD' } }],
    },
    tenderEvaluationLines: { lines: lines() },
    currencies: { nodes: [{ code: 'NZD' }] },
    ...overrides,
  },
});

const report = (args, overrides) => convert_data(response(args, overrides)).data.evaluation;
const lineOne = args => report(args).groups.find(g => g.lineNumber === 1);
const names = group => group.quotes.map(q => q.supplierName);
const PRICE_BLIND = { includePrices: false };

describe("OMS-REG-PRCM-EVL-10.1: the Evaluation Report is one of a tender's reports", () => {
  it('is a TENDER report reading the quotes through tenderEvaluationLines', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.code).toBe('tender-evaluation-report');
    expect(manifest.name).toBe('Evaluation Report');
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).toMatch(/\btenderEvaluationLines\(storeId: \$storeId, tenderId: \$dataId\)/);
  });

  it('heads the report with the tender and how many invited suppliers responded, out of how many', () => {
    expect(report()).toMatchObject({
      number: 42,
      description: 'Essential medicines 2027',
      responseDeadlineDatetime: '2027-01-05T04:00:00+00:00',
      respondedCount: 2,
      invitedCount: 3,
    });
  });
});

describe("OMS-REG-PRCM-EVL-10.9: each line's quotes with their outcome, rank and evaluator comment", () => {
  it('gives each row the offer, the prices, the outcome with the preferred mark, the rank and the comment', () => {
    const [xray, alpha] = lineOne().quotes;
    expect(xray).toEqual({
      supplierName: 'Xray Health',
      manufacturer: 'Maker Ltd',
      packsText: '100 × 20',
      offeredQuantityText: '2,000',
      shelfLife: '24 months',
      deliveryTime: '12 weeks',
      // In the quote's currency, with the store's amount in brackets
      pricePerPackText: '4.50 USD (7.50 NZD)',
      totalInStoreCurrencyText: '150.00',
      evaluationOutcome: 'ACCEPTABLE',
      isPreferred: true,
      rank: 1,
      evaluatorComment: '',
    });
    expect(alpha).toMatchObject({ rank: 2, isPreferred: false, evaluatorComment: 'Longer lead time' });
  });

  it("gives a quote in the store's currency, or with no rate, just its own price", () => {
    const own = response();
    own.data.tenderEvaluationLines.lines[1].quotes = [
      quote('q-nzd', 'Kiwi Pharma', 'ACCEPTABLE', 1, {
        currencyCode: 'NZD',
        pricePerPack: 7.5,
      }),
      quote('q-gbp', 'London Labs', 'ACCEPTABLE', 2, {
        currencyCode: 'GBP',
        pricePerPackInStoreCurrency: null,
      }),
    ];
    const rows = convert_data(own).data.evaluation.groups[0].quotes;
    expect(rows.map(q => q.pricePerPackText)).toEqual(['7.50 NZD', '4.50 GBP']);
  });

  it('groups the quotes by line, in line-number order', () => {
    expect(report().groups.map(g => g.lineNumber)).toEqual([1, 2]);
  });

  it('lists the rates used, as "code rate (date)"', () => {
    expect(report().exchangeRates.rates).toEqual([
      { currencyCode: 'USD', text: 'USD 1.6667 (10 Jan 2027)' },
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-10.10: each line is headed with its evaluation note', () => {
  it('heads the line with its item, what it asks for, its supply conditions and its evaluation note', () => {
    expect(lineOne()).toMatchObject({
      lineNumber: 1,
      itemCode: 'AMX500',
      itemName: 'Amoxicillin 500mg capsules',
      packSizeText: '100',
      numberOfPacksText: '20',
      requestedTotalText: '2,000',
      requestedText: '100 × 20 = 2,000 capsule',
      supplyConditions: 'Cold chain',
      evaluationNote: 'Prefer the local supplier',
    });
  });

  it('reads just the total and unit for a line asking for units, not packs', () => {
    const units = response();
    units.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', [], { packSize: null, numberOfPacks: null }),
    ];
    expect(convert_data(units).data.evaluation.groups[0].requestedText).toBe('2,000 capsule');
  });
});

describe('OMS-REG-PRCM-EVL-10.14: acceptable quotes by rank, then those not evaluated, then the disqualified ones', () => {
  it('runs by rank, then not evaluated, then disqualified, each by supplier name', () => {
    expect(names(lineOne())).toEqual([
      'Xray Health',
      'Alpha Medical',
      'Bravo Ltd',
      'Yankee Pharma',
      'Delta Supplies',
      'Zulu Labs',
    ]);
  });

  it('runs price blind by outcome, then by supplier name, not by rank', () => {
    expect(names(lineOne(PRICE_BLIND))).toEqual([
      'Alpha Medical',
      'Xray Health',
      'Bravo Ltd',
      'Yankee Pharma',
      'Delta Supplies',
      'Zulu Labs',
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-10.11: without prices, no price, total, rank or rate', () => {
  it('asks whether to include prices, on by default', () => {
    const properties = argumentSchema.definitions.EvaluationReportOptions.properties;
    expect(properties.includePrices).toMatchObject({ type: 'boolean', default: true });
    expect(argumentUi.elements).toEqual([
      { type: 'Control', scope: '#/properties/includePrices', label: 'Include prices' },
    ]);
  });

  it('includes prices unless they are left out', () => {
    expect(report().includePrices).toBe(true);
    expect(report({ includePrices: true }).includePrices).toBe(true);
    expect(report({ includePrices: null }).includePrices).toBe(true);
    expect(report(PRICE_BLIND).includePrices).toBe(false);
  });

  it('holds no price, currency, total, rank or rate anywhere in a price-blind copy', () => {
    const blind = report(PRICE_BLIND);
    expect(blind.exchangeRates).toBeNull();
    expect(blind.storeCurrencyCode).toBe('');
    for (const row of lineOne(PRICE_BLIND).quotes) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'supplierName',
          'manufacturer',
          'packsText',
          'offeredQuantityText',
          'shelfLife',
          'deliveryTime',
          'evaluationOutcome',
          'isPreferred',
          'evaluatorComment',
        ].sort()
      );
    }
    // Nothing of the raw quotes is left to print a price from
    const json = JSON.stringify(convert_data(response(PRICE_BLIND)).data);
    expect(json).not.toMatch(/4\.5|7\.5|150|1\.6667|pricePerPack|totalIn|"rank"/);
  });

  it('keeps the outcome and the preferred mark', () => {
    const xray = lineOne(PRICE_BLIND).quotes.find(q => q.supplierName === 'Xray Health');
    expect(xray).toMatchObject({ evaluationOutcome: 'ACCEPTABLE', isPreferred: true });
  });
});

describe('OMS-REG-PRCM-EVL-10.12: a line with no quotes reads "No quotes received"', () => {
  it('lists line 2, which has no quotes, with no rows', () => {
    expect(report().groups.find(g => g.lineNumber === 2)).toMatchObject({ itemCode: 'ORS', quotes: [] });
  });

  it('reads "No quotes received" for it in the template', () => {
    const template = readFileSync(join(__dirname, '../../../src/template.html'), 'utf8');
    expect(template).toMatch(/\{% if group.quotes \| length == 0 -%\}\s*<div class="no-quotes">\{\{ t\(k="report.no-quotes-received", f="No quotes received"\) \}\}/);
  });
});

describe('OMS-REG-PRCM-EVL-10.13: a report printed before the rates are confirmed says they aren\'t', () => {
  it('has no confirmed time while the rates are not confirmed', () => {
    const rates = {
      exchangeRatesConfirmedDatetime: null,
      nodes: [{ rate: 1.6667, rateDate: '2027-01-10', quoteCount: 6, currency: { code: 'USD' } }],
    };
    expect(report({}, { tenderExchangeRates: rates }).exchangeRates.confirmedDatetime).toBeNull();
    const header = readFileSync(join(__dirname, '../../../src/header.html'), 'utf8');
    expect(header).toContain('f="Rates not confirmed"');
  });
});

describe("OMS-REG-PRCM-EVL-09.4: a direct-contracting tender's Evaluation Report lists each quote with its outcome", () => {
  it("lists the one supplier's quotes, acceptable by rank, then not evaluated", () => {
    const direct = response();
    direct.data.tenderSuppliers.nodes = [{ id: 's1', dateResponded: '2026-12-20', counts: { quotes: 3 } }];
    direct.data.tenderEvaluationLines.lines = [
      line('line-1', 1, 'AMX500', 'Amoxicillin', [
        quote('q-3', 'Solo Pharma', 'NOT_EVALUATED', null, { manufacturerName: 'Third Labs' }),
        quote('q-2', 'Solo Pharma', 'ACCEPTABLE', 2, { manufacturerName: 'Alpha Labs' }),
        quote('q-1', 'Solo Pharma', 'ACCEPTABLE', 1, { manufacturerName: 'Beta Labs' }),
      ]),
    ];
    const evaluation = convert_data(direct).data.evaluation;
    expect(evaluation).toMatchObject({ respondedCount: 1, invitedCount: 1 });
    expect(
      evaluation.groups[0].quotes.map(q => [q.manufacturer, q.evaluationOutcome, q.rank])
    ).toEqual([
      // By rank, not by manufacturer
      ['Beta Labs', 'ACCEPTABLE', 1],
      ['Alpha Labs', 'ACCEPTABLE', 2],
      ['Third Labs', 'NOT_EVALUATED', ''],
    ]);
  });
});
