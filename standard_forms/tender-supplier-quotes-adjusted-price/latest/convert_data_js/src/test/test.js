import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import manifest from '../../../report-manifest.json';

// Each line and quote is shaped as tenderEvaluationLines returns them, with the
// figures in the store's currency the server works out. The server's lowest
// mark (isLowest) compares unit costs, so it is on Alpha; the report marks its
// own lowest, by adjusted unit cost.
const line = (id, lineNumber, code, name, totalQuantity, quotes) => ({
  id,
  lineNumber,
  item: { code, name },
  itemName: name,
  totalQuantity,
  quotes,
});

const quote = (id, supplierName, unitCost, priceAdjustmentPercent, overrides) => ({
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
  priceAdjustmentPercent,
  adjustedUnitCost: unitCost * (1 + priceAdjustmentPercent / 100),
  isLowest: false,
  totalInStoreCurrency: unitCost * 2000,
  deliveryTime: '12 weeks',
  shelfLife: '24 months',
  ...overrides,
});

// Line 1: Alpha is cheapest as quoted, Zeta lowest once adjusted; Beta,
// disqualified, would be lower still
const lines = () => [
  line('line-1', 1, 'AMX500', 'Amoxicillin 500mg capsules', 2000, [
    quote('q-1a', 'Alpha Medical', 0.04, 25, { isLowest: true }),
    quote('q-1z', 'Zeta Pharma', 0.05, -20),
    quote('q-1b', 'Beta Supplies', 0.02, 0, { evaluationOutcome: 'DISQUALIFIED' }),
    quote('q-1c', 'Cardinal', 0.06, 0),
  ]),
  line('line-2', 2, 'ORS', 'Oral rehydration salts', 3000, [
    quote('q-2a', 'Alpha Medical', 0.1, 0),
  ]),
];

const response = (overrides = {}) => ({
  arguments: { timezone: 'Pacific/Auckland' },
  data: {
    tender: {
      id: 'tender-1',
      number: 42,
      description: 'Essential medicines 2027',
      responseDeadlineDatetime: '2027-01-05T04:00:00+00:00',
    },
    tenderExchangeRates: {
      exchangeRatesConfirmedDatetime: null,
      nodes: [{ rate: 1.6667, rateDate: '2027-01-10', quoteCount: 2, currency: { code: 'USD' } }],
    },
    tenderEvaluationLines: { lines: lines() },
    currencies: { nodes: [{ code: 'NZD' }] },
    ...overrides,
  },
});

const report = () => convert_data(response()).data.supplierQuotes;
const group = lineNumber => report().groups.find(g => g.lineNumber === lineNumber);

describe("OMS-REG-PRCM-EVL-10.1: Supplier Quotes with Adjusted Price is one of a tender's reports", () => {
  it('is a TENDER report reading the quotes through tenderEvaluationLines', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.code).toBe('tender-supplier-quotes-adjusted-price');
    expect(manifest.name).toBe('Supplier Quotes with Adjusted Price');
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).toMatch(/\btenderEvaluationLines\(storeId: \$storeId, tenderId: \$dataId\)/);
  });
});

describe("OMS-REG-PRCM-EVL-10.7: each line's quotes with their adjustment and adjusted unit cost, from the lowest", () => {
  it('runs from the lowest adjusted unit cost', () => {
    expect(group(1).quotes.map(q => q.supplierName)).toEqual([
      'Beta Supplies',
      'Zeta Pharma',
      'Alpha Medical',
      'Cardinal',
    ]);
  });

  it("gives each row the quote's price adjustment and adjusted unit cost beside its unit cost", () => {
    const [, zeta, alpha] = group(1).quotes;
    expect(zeta).toMatchObject({
      unitCostText: '0.05',
      priceAdjustmentText: '-20%',
      adjustedUnitCostText: '0.04',
    });
    expect(alpha).toMatchObject({
      unitCostText: '0.04',
      priceAdjustmentText: '+25%',
      adjustedUnitCostText: '0.05',
    });
  });

  it('shows the manufacturer as open mSupply names it and the delivery time as the supplier gave it', () => {
    expect(group(1).quotes[0]).toMatchObject({ manufacturer: 'Maker Ltd', deliveryTime: '12 weeks' });
  });

  it('marks the lowest adjusted unit cost, not the server\'s lowest unit cost', () => {
    const marked = group(1)
      .quotes.filter(q => q.isLowest)
      .map(q => q.supplierName);
    expect(marked).toEqual(['Zeta Pharma']);
    // A line with one quote has no lowest
    expect(group(2).quotes[0].isLowest).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-10.8: how much more than the lowest each quote costs', () => {
  it('gives each other quote its adjusted unit cost above the lowest, as a percentage of the lowest', () => {
    const byName = Object.fromEntries(group(1).quotes.map(q => [q.supplierName, q.aboveLowestText]));
    // Lowest 0.04: Alpha 0.05 is 25% more, Cardinal 0.06 is 50% more
    expect(byName).toEqual({
      'Zeta Pharma': '',
      'Alpha Medical': '+25.0%',
      'Cardinal': '+50.0%',
      // Disqualified and cheaper: below the lowest
      'Beta Supplies': '-50.0%',
    });
  });

  it('gives none on a line with no lowest quote', () => {
    expect(group(2).quotes[0].aboveLowestText).toBe('');
  });
});

describe('OMS-REG-PRCM-EVL-10.6: the rates used, each with its date', () => {
  it('lists the rate of each currency the quotes are in, as "code rate (date)"', () => {
    expect(report().exchangeRates.rates).toEqual([
      { currencyCode: 'USD', text: 'USD 1.6667 (10 Jan 2027)' },
    ]);
  });
});

describe("OMS-REG-PRCM-EVL-10.13: a report printed before the rates are confirmed says they aren't", () => {
  it('has no confirmed time while the rates are not confirmed', () => {
    expect(report().exchangeRates.confirmedDatetime).toBeNull();
    const header = readFileSync(join(__dirname, '../../../src/header.html'), 'utf8');
    expect(header).toContain('f="Rates not confirmed"');
  });
});
