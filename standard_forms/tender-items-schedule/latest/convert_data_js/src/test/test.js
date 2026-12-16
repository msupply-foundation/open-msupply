import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import manifest from '../../../report-manifest.json';

// A tender line as the report's query returns it, plus the team-only fields a
// line also holds, to show they never reach the schedule
const line = overrides => ({
  lineNumber: 1,
  itemCode: 'AMX500',
  itemName: 'Amoxicillin 500mg capsules',
  unitName: 'capsule',
  productSpecifications: null,
  packSize: 100,
  numberOfPacks: 20,
  totalQuantity: 2000,
  supplyConditions: 'Shelf life of at least 24 months on delivery',
  internalComment: 'Last supplier was late',
  estimatedPricePerUnit: 0.05,
  ...overrides,
});

const response = ({ status = 'PLANNING', lines = [line()] } = {}) => ({
  arguments: { timezone: 'Pacific/Auckland' },
  data: {
    tender: {
      id: 'tender-1',
      number: 42,
      description: 'Essential medicines 2027',
      incoterm: 'CIF',
      status,
    },
    tenderLines: { nodes: lines },
  },
});

const schedule = input => convert_data(input).data.schedule;

describe("OMS-REG-PRCM-ITM-09.1: offered among the tender's reports, with no options", () => {
  it('is a TENDER report with no argument schema', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.name).toBe('Tender Items Schedule');
    expect(manifest.arguments).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-09.2: the heading names the tender and its Incoterm', () => {
  it('carries the number, description and Incoterm', () => {
    const { number, description, incoterm } = schedule(response());
    expect({ number, description, incoterm }).toEqual({
      number: 42,
      description: 'Essential medicines 2027',
      incoterm: 'CIF',
    });
  });

  it('leaves a missing description or Incoterm blank', () => {
    const input = response();
    input.data.tender.description = null;
    input.data.tender.incoterm = null;
    const { description, incoterm } = schedule(input);
    expect({ description, incoterm }).toEqual({ description: '', incoterm: '' });
  });
});

describe('OMS-REG-PRCM-ITM-09.3: every line, in line-number order', () => {
  it('lists every line sorted by line number', () => {
    const lines = [3, 1, 4, 2].map(lineNumber => line({ lineNumber }));
    expect(schedule(response({ lines })).rows.map(row => row.lineNumber)).toEqual([
      1, 2, 3, 4,
    ]);
  });

  it('reads lines that arrive as an object keyed by index', () => {
    const lines = { 0: line({ lineNumber: 2 }), 1: line({ lineNumber: 1 }) };
    expect(schedule(response({ lines })).rows.map(row => row.lineNumber)).toEqual([
      1, 2,
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-09.4: each row has the schedule columns', () => {
  it('gives the line number, code, item, specifications, pack size, packs, total, unit and supply conditions', () => {
    const [row] = schedule(
      response({
        lines: [
          line({
            productSpecifications: 'Blister packed',
            packSize: 1000,
            numberOfPacks: 12,
            totalQuantity: 12000,
          }),
        ],
      }),
    ).rows;
    expect(row).toEqual({
      lineNumber: 1,
      itemCode: 'AMX500',
      itemName: 'Amoxicillin 500mg capsules',
      productSpecifications: 'Blister packed',
      packSizeText: '1,000',
      numberOfPacksText: '12',
      totalQuantityText: '12,000',
      unitName: 'capsule',
      supplyConditions: 'Shelf life of at least 24 months on delivery',
    });
  });

  it('leaves the pack size and packs blank on a line asking for a total only', () => {
    const [row] = schedule(
      response({
        lines: [line({ packSize: null, numberOfPacks: null, totalQuantity: 250.5 })],
      }),
    ).rows;
    expect([row.packSizeText, row.numberOfPacksText, row.totalQuantityText]).toEqual([
      '',
      '',
      '250.5',
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-09.5: no internal comment or estimated price', () => {
  it('drops both from every row, and the raw lines from the data', () => {
    const result = convert_data(response());
    const text = JSON.stringify(result);
    expect(text).not.toContain('Last supplier was late');
    expect(text).not.toContain('estimatedPricePerUnit');
    expect(text).not.toContain('internalComment');
    expect(result.data.tenderLines).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-09.6: marked Draft in Planning', () => {
  it('is a draft in Planning', () => {
    expect(schedule(response({ status: 'PLANNING' })).isDraft).toBe(true);
  });

  it.each([
    'CONFIRMED',
    'ADVERTISED',
    'RESPONSES_RECEIVED',
    'EVALUATION',
    'NEGOTIATION_AND_AWARD',
    'FINALISED',
  ])('is not a draft when %s', status => {
    expect(schedule(response({ status })).isDraft).toBe(false);
  });
});

describe("OMS-REG-PRCM-ITM-09.7: the line's frozen item details after confirmation", () => {
  // The server resolves a confirmed line's name, unit and specifications to
  // the ones kept at confirmation; the item's current details also travel on
  // the line's item, which the schedule never reads
  it("prints the line's item name, unit and specifications, not the item's", () => {
    const [row] = schedule(
      response({
        status: 'CONFIRMED',
        lines: [
          line({
            itemName: 'Amoxicillin 500mg capsules',
            unitName: 'capsule',
            productSpecifications: 'Blister packed, 10 x 10',
            item: { name: 'Amoxicillin 500mg caps (renamed)', unitName: 'cap' },
          }),
        ],
      }),
    ).rows;
    expect([row.itemName, row.unitName, row.productSpecifications]).toEqual([
      'Amoxicillin 500mg capsules',
      'capsule',
      'Blister packed, 10 x 10',
    ]);
  });
});
