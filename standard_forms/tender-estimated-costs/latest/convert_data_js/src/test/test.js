import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import manifest from '../../../report-manifest.json';
import argumentSchema from '../../../argument_schemas/arguments.json';
import argumentUi from '../../../argument_schemas/arguments_ui.json';

// tenderEstimatedCosts works the figures out; the report formats them. Each
// line is shaped as the query returns it.
const line = overrides => ({
  lineNumber: 1,
  item: { code: 'AMX500', name: 'Amoxicillin 500mg capsules' },
  packSize: 100,
  numberOfPacks: 20,
  totalQuantity: 2000,
  pricePerUnit: 0.05,
  predictedPricePerPack: 5,
  predictedCost: 100,
  lastPurchase: null,
  ...overrides,
});

const response = ({
  basis = 'LAST_PURCHASE',
  months = 12,
  lines = [line()],
  linesWithoutPrice = 0,
  totalCost = 100,
} = {}) => ({
  arguments: { basis, months, timezone: 'Pacific/Auckland' },
  data: {
    tender: { id: 'tender-1', number: 42, description: 'Essential medicines 2027' },
    tenderEstimatedCosts: { lines, linesWithoutPrice, months, totalCost },
    currencies: { nodes: [{ code: 'NZD' }] },
  },
});

const costs = input => convert_data(input).data.estimatedCosts;
const properties = argumentSchema.definitions.EstimatedCostsOptions.properties;
const control = key =>
  argumentUi.elements.find(element => element.scope === `#/properties/${key}`);

describe('OMS-REG-PRCM-PLN-04.1: asks for the basis, on the tender it is printed from', () => {
  it('is a TENDER report that asks which basis to predict the cost on', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.arguments.schema).toBe('argument_schemas/arguments.json');
    expect(properties.basis.enum).toEqual([
      'LAST_PURCHASE',
      'AVERAGE_PRICE',
      'ESTIMATED_PRICE',
    ]);
    expect(control('basis').options.show).toEqual([
      ['LAST_PURCHASE', 'Last purchase'],
      ['AVERAGE_PRICE', 'Average price'],
      ['ESTIMATED_PRICE', 'Estimated price'],
    ]);
  });

  it('asks for no tender: the tender is the one the report is printed from', () => {
    expect(Object.keys(properties)).toEqual(['basis', 'months']);
    expect(costs(response()).number).toBe(42);
  });

  it('queries on last purchase when printed with no basis', () => {
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).toMatch(/\$basis: TenderEstimatedCostBasis = LAST_PURCHASE\b/);
  });

  it("names the chosen basis, and falls back to last purchase when there isn't one", () => {
    expect(costs(response({ basis: 'ESTIMATED_PRICE' })).basis).toBe('ESTIMATED_PRICE');
    const input = response();
    delete input.arguments.basis;
    expect(costs(input).basis).toBe('LAST_PURCHASE');
  });
});

describe('OMS-REG-PRCM-PLN-04.5: average price asks for months, 12 by default', () => {
  it('has a months option defaulting to 12, shown for average price', () => {
    expect(properties.months).toMatchObject({ type: 'integer', default: 12, minimum: 1 });
    expect(control('months').rule).toEqual({
      effect: 'SHOW',
      condition: {
        scope: '#/properties/basis',
        schema: { const: 'AVERAGE_PRICE' },
      },
    });
  });

  it('reports the months the average covers', () => {
    expect(costs(response({ basis: 'AVERAGE_PRICE', months: 3 })).months).toBe(3);
    const input = response({ basis: 'AVERAGE_PRICE' });
    delete input.data.tenderEstimatedCosts.months;
    expect(costs(input).months).toBe(12);
  });
});

describe("OMS-REG-PRCM-PLN-04.2, .3, .8, .12: the last purchase's received line", () => {
  it('shows the date received, pack size and cost price per pack of the purchase used', () => {
    const [row] = costs(
      response({
        lines: [
          line({
            pricePerUnit: 0.048,
            lastPurchase: {
              receivedDatetime: '2026-09-02T03:00:00+00:00',
              packSize: 500,
              costPricePerPack: 24,
            },
          }),
        ],
      }),
    ).rows;
    expect(row.purchase).toEqual({
      receivedDatetime: '2026-09-02T03:00:00+00:00',
      packSizeText: '500',
      costPricePerPackText: '24.00',
    });
  });

  it('shows the purchase columns for last purchase only', () => {
    expect(costs(response()).isLastPurchase).toBe(true);
    expect(costs(response({ basis: 'AVERAGE_PRICE' })).isLastPurchase).toBe(false);
    expect(costs(response({ basis: 'ESTIMATED_PRICE' })).isLastPurchase).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-04.4, .6, .7: the predicted price per pack', () => {
  it("prints the line's predicted price per pack, keeping small prices to four decimals", () => {
    const rows = costs(
      response({
        lines: [
          line({ lineNumber: 1, predictedPricePerPack: 5 }),
          line({ lineNumber: 2, predictedPricePerPack: 0.0125 }),
          line({ lineNumber: 3, predictedPricePerPack: 1234.5 }),
        ],
      }),
    ).rows;
    expect(rows.map(row => row.predictedPricePerPackText)).toEqual([
      '5.00',
      '0.0125',
      '1,234.50',
    ]);
  });

  it('shows the pack size and number of packs of the line', () => {
    const [row] = costs(response({ lines: [line({ packSize: 1000, numberOfPacks: 12 })] }))
      .rows;
    expect([row.packSizeText, row.quantityText, row.isTotalQuantity]).toEqual([
      '1,000',
      '12',
      false,
    ]);
  });
});

describe('OMS-REG-PRCM-PLN-04.9, .13: the predicted cost', () => {
  it("prints the line's predicted cost as money", () => {
    const [row] = costs(response({ lines: [line({ predictedCost: 1234567.891 })] })).rows;
    expect(row.predictedCostText).toBe('1,234,567.89');
  });

  it('shows the total in place of the number of packs on a line asking for a total only', () => {
    const [row] = costs(
      response({
        lines: [
          line({
            packSize: null,
            numberOfPacks: null,
            totalQuantity: 2500,
            pricePerUnit: 0.05,
            predictedPricePerPack: null,
            predictedCost: 125,
          }),
        ],
      }),
    ).rows;
    expect(row).toMatchObject({
      isTotalQuantity: true,
      quantityText: '2,500',
      packSizeText: '',
      predictedPricePerPackText: '',
      predictedCostText: '125.00',
    });
  });
});

describe('OMS-REG-PRCM-PLN-04.10, .11: lines with no price', () => {
  const noPrice = line({
    lineNumber: 2,
    pricePerUnit: null,
    predictedPricePerPack: null,
    predictedCost: null,
  });

  it('marks a line with no price on the basis, with no figures for it', () => {
    const [, row] = costs(response({ lines: [line(), noPrice], linesWithoutPrice: 1 }))
      .rows;
    expect(row).toMatchObject({
      hasPrice: false,
      predictedPricePerPackText: '',
      predictedCostText: '',
    });
  });

  it('gives the number of lines with no price', () => {
    expect(
      costs(response({ lines: [line(), noPrice], linesWithoutPrice: 1 })).linesWithoutPrice,
    ).toBe(1);
  });

  it('marks a line with no estimated price on the estimated price basis', () => {
    const [row] = costs(
      response({ basis: 'ESTIMATED_PRICE', lines: [noPrice], linesWithoutPrice: 1 }),
    ).rows;
    expect(row.hasPrice).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-04.14: the total', () => {
  it('prints the total predicted cost in the store currency', () => {
    const result = costs(response({ totalCost: 2345.5 }));
    expect([result.totalCostText, result.currencyCode]).toEqual(['2,345.50', 'NZD']);
  });

  it('lists the lines in line-number order', () => {
    const lines = [3, 1, 2].map(lineNumber => line({ lineNumber }));
    expect(costs(response({ lines })).rows.map(row => row.lineNumber)).toEqual([1, 2, 3]);
  });
});
