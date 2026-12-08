import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import manifest from '../../../report-manifest.json';
import argumentSchema from '../../../argument_schemas/arguments.json';
import argumentUi from '../../../argument_schemas/arguments_ui.json';

// Each line and quote is shaped as tenderLines and tenderQuotes return them.
const line = (id, lineNumber, itemCode, itemName, totalQuantity) => ({
  id,
  lineNumber,
  itemCode,
  itemName,
  totalQuantity,
});

const quote = (id, tenderLineId, supplierNameId, supplierName, overrides) => ({
  id,
  tenderLineId,
  supplierNameId,
  supplierName,
  supplierCode: supplierName.slice(0, 3).toUpperCase(),
  supplierReference: `${id}-ref`,
  offeredNumberOfPacks: 20,
  offeredPackSize: 100,
  pricePerPack: 4.5,
  currencyCode: 'USD',
  shelfLife: '24 months',
  // As the supplier wrote it, and as open mSupply names the manufacturer it
  // links to
  manufacturer: 'MAKER LTD.',
  manufacturerName: 'Maker Ltd',
  deliveryTime: '12 weeks',
  deliveryMethod: 'SEA',
  supplierComment: null,
  ...overrides,
});

// Lines out of line order; line 2 has no quote
const lines = [
  line('line-3', 3, 'PCM500', 'Paracetamol 500mg tablets', 25000),
  line('line-1', 1, 'AMX500', 'Amoxicillin 500mg capsules', 2000),
  line('line-2', 2, 'ORS', 'Oral rehydration salts', 3000),
];
const quotes = [
  quote('q-3z', 'line-3', 'name-zeta', 'Zeta Pharma'),
  quote('q-1z', 'line-1', 'name-zeta', 'Zeta Pharma', { currencyCode: 'EUR' }),
  quote('q-1a', 'line-1', 'name-alpha', 'Alpha Medical', {
    pricePerPack: 0.0125,
    deliveryTime: '2 weeks, stock on hand',
    deliveryMethod: 'Courier',
    supplierComment: 'Price held for 90 days',
  }),
];

const supplierNames = {
  'name-alpha': 'Alpha Medical',
  'name-zeta': 'Zeta Pharma',
  'name-nobody': 'Bio Farma',
};

const response = (args = {}) => ({
  arguments: { timezone: 'Pacific/Auckland', ...args },
  data: {
    tender: { id: 'tender-1', number: 42, description: 'Essential medicines 2027' },
    tenderLines: { nodes: lines },
    tenderQuotes: { nodes: quotes },
    // The names query returns one name: the chosen supplier's, or, with none
    // chosen, whichever name comes first
    names: {
      nodes: [
        args.supplierId
          ? { id: args.supplierId, name: supplierNames[args.supplierId] }
          : { id: 'name-first', name: 'First Name Ltd' },
      ],
    },
  },
});

const report = args => convert_data(response(args)).data.linesWithQuotes;
const groupSummary = groups =>
  groups.map(group => [group.lineNumber, group.quotes.map(q => q.supplierName)]);

describe('OMS-REG-PRCM-SRC-10.1: each quote under its tender line, in line-number order', () => {
  it('is a TENDER report reading the quotes through tenderQuotes', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.name).toBe('Tender Lines with Supplier Quote');
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).toMatch(/\btenderQuotes\(storeId: \$storeId, tenderId: \$dataId\)/);
  });

  it('groups the quotes by line, in line-number order', () => {
    expect(groupSummary(report().groups)).toEqual([
      [1, ['Alpha Medical', 'Zeta Pharma']],
      [2, []],
      [3, ['Zeta Pharma']],
    ]);
  });

  it("starts each group with the line's number, item code, item name and requested quantity", () => {
    const [first] = report().groups;
    expect(first).toMatchObject({
      lineNumber: 1,
      itemCode: 'AMX500',
      itemName: 'Amoxicillin 500mg capsules',
      requestedTotalText: '2,000',
    });
  });

  it('gives each row the supplier and every detail of the quote, in its own currency', () => {
    const [alpha, zeta] = report().groups[0].quotes;
    expect(alpha).toEqual({
      supplierName: 'Alpha Medical',
      supplierCode: 'ALP',
      supplierReference: 'q-1a-ref',
      offeredNumberOfPacksText: '20',
      offeredPackSizeText: '100',
      pricePerPackText: '0.0125',
      currencyCode: 'USD',
      shelfLife: '24 months',
      deliveryTime: '2 weeks, stock on hand',
      manufacturer: 'Maker Ltd',
      deliveryMethod: 'Courier',
      supplierComment: 'Price held for 90 days',
    });
    expect(zeta.pricePerPackText).toBe('4.50');
    expect(zeta.currencyCode).toBe('EUR');
  });

  it('prints Sea, Air and Road in the user\'s language, and any other method as the supplier gave it', () => {
    const template = readFileSync(join(__dirname, '../../../src/template.html'), 'utf8');
    expect(template).toMatch(/quote.deliveryMethod == "SEA" -%\}\{\{ t\(k="report.delivery-method-sea", f="Sea"\) \}\}/);
    expect(template).toMatch(/quote.deliveryMethod == "AIR" -%\}\{\{ t\(k="report.delivery-method-air", f="Air"\) \}\}/);
    expect(template).toMatch(/quote.deliveryMethod == "ROAD" -%\}\{\{ t\(k="report.delivery-method-road", f="Road"\) \}\}/);
    expect(template).toMatch(/\{%- else -%\}\{\{ quote.deliveryMethod \}\}/);
  });

  it('shows the manufacturer the supplier wrote when it links to none in open mSupply', () => {
    const input = response();
    input.data.tenderQuotes.nodes = [
      quote('q-0', 'line-1', 'name-alpha', 'Alpha Medical', {
        manufacturer: 'Unlisted Labs',
        manufacturerName: 'Unlisted Labs',
      }),,
    ];
    expect(convert_data(input).data.linesWithQuotes.groups[0].quotes[0].manufacturer).toBe('Unlisted Labs');
  });

  it('leaves the raw quotes out, so only the groups can print', () => {
    const data = convert_data(response()).data;
    expect(data.tenderQuotes).toBeUndefined();
    expect(data.tenderLines).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-SRC-10.2: a tender line with no quote is listed with nothing under it', () => {
  it('lists line 2, which has no quote, with no rows', () => {
    const lineTwo = report().groups.find(group => group.lineNumber === 2);
    expect(lineTwo).toMatchObject({ itemCode: 'ORS', quotes: [] });
  });

  it('lists every line when the tender has no quotes at all', () => {
    const input = response();
    input.data.tenderQuotes.nodes = [];
    const groups = convert_data(input).data.linesWithQuotes.groups;
    expect(groupSummary(groups)).toEqual([
      [1, []],
      [2, []],
      [3, []],
    ]);
  });
});

describe("OMS-REG-PRCM-SRC-10.3: for one supplier, only that supplier's quotes", () => {
  const properties = argumentSchema.definitions.SupplierQuoteOptions.properties;

  it('asks for one supplier, empty meaning all of them, which is the default', () => {
    expect(properties.supplierId.type).toEqual(['string', 'null']);
    expect(properties.supplierId.default).toBeNull();
    expect(argumentUi.elements).toEqual([
      {
        type: 'NameSearch',
        scope: '#/properties/supplierId',
        label: 'T#label.supplier',
        options: { nameType: 'supplier', clearable: true },
      },
    ]);
  });

  it("lists only the chosen supplier's quotes, and still every line", () => {
    const chosen = report({ supplierId: 'name-alpha' });
    expect(groupSummary(chosen.groups)).toEqual([
      [1, ['Alpha Medical']],
      [2, []],
      [3, []],
    ]);
    expect(chosen.isOneSupplier).toBe(true);
    expect(chosen.supplierName).toBe('Alpha Medical');
  });

  it('lists every supplier when none is chosen', () => {
    for (const args of [{}, { supplierId: null }, { supplierId: '' }]) {
      const all = report(args);
      expect(all.isOneSupplier).toBe(false);
      expect(groupSummary(all.groups)[0]).toEqual([1, ['Alpha Medical', 'Zeta Pharma']]);
    }
  });

  it('lists no quotes for a supplier that has none on the tender, and names it', () => {
    const none = report({ supplierId: 'name-nobody' });
    expect(none.groups.every(group => group.quotes.length === 0)).toBe(true);
    expect(none.groups).toHaveLength(3);
    expect(none.isOneSupplier).toBe(true);
    expect(none.supplierName).toBe('Bio Farma');
  });

  it("names the chosen supplier from its quote when the name isn't returned", () => {
    const input = response({ supplierId: 'name-alpha' });
    input.data.names = { nodes: [] };
    expect(convert_data(input).data.linesWithQuotes.supplierName).toBe('Alpha Medical');
  });

  it('names no supplier when none is chosen, and leaves the name lookup out', () => {
    const data = convert_data(response()).data;
    expect(data.linesWithQuotes.supplierName).toBe('');
    expect(data.names).toBeUndefined();
  });

  it('reads the chosen name with a query that needs no more than store access', () => {
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).toMatch(/\$supplierId: String\b/);
    expect(query).toMatch(/names\(\s*storeId: \$storeId\s*filter: \{ id: \{ equalTo: \$supplierId \} \}/);
  });
});
