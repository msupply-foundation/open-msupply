import { convert_data } from '../convert_data';
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import manifest from '../../../report-manifest.json';
import argumentSchema from '../../../argument_schemas/arguments.json';
import argumentUi from '../../../argument_schemas/arguments_ui.json';

// Each invited supplier is shaped as tenderSuppliers returns it, each quote as
// tenderQuotes does.
const invited = (id, nameId, name, overrides) => ({
  id,
  supplier: { id: nameId, name },
  dateSent: '2026-12-01',
  dateResponded: '2026-12-20',
  supplierReference: `${nameId}-response`,
  validUntilDate: '2027-06-30',
  counts: { linesBid: 0, quotes: 0 },
  ...overrides,
});

const quote = (id, tenderSupplierId, lineNumber, itemCode, overrides) => ({
  id,
  tenderSupplierId,
  lineNumber,
  itemCode,
  itemName: `${itemCode} item`,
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

const suppliers = () => [
  invited('ts-zeta', 'name-zeta', 'Zeta Pharma', { counts: { linesBid: 2, quotes: 3 } }),
  invited('ts-bio', 'name-bio', 'Bio Farma', {
    dateResponded: null,
    supplierReference: null,
    validUntilDate: null,
  }),
  invited('ts-alpha', 'name-alpha', 'Alpha Medical', { counts: { linesBid: 1, quotes: 1 } }),
];

// Zeta's quotes out of line order, two of them on line 1
const quotes = () => [
  quote('q-z3', 'ts-zeta', 3, 'PCM500'),
  quote('q-z1b', 'ts-zeta', 1, 'AMX500', { manufacturerName: 'Zed Labs' }),
  quote('q-z1a', 'ts-zeta', 1, 'AMX500', { manufacturerName: 'Acme Labs', currencyCode: 'EUR' }),
  quote('q-a1', 'ts-alpha', 1, 'AMX500', {
    pricePerPack: 0.0125,
    deliveryTime: '2 weeks, stock on hand',
    deliveryMethod: 'Courier',
    supplierComment: 'Price held for 90 days',
  }),
];

const response = (args = {}) => ({
  arguments: { timezone: 'Pacific/Auckland', ...args },
  data: {
    tender: {
      id: 'tender-1',
      number: 42,
      description: 'Essential medicines 2027',
      responseDeadlineDatetime: '2027-01-05T04:00:00+00:00',
    },
    tenderSuppliers: { nodes: suppliers() },
    tenderQuotes: { nodes: quotes() },
    names: {
      nodes: [
        args.supplierId
          ? { id: args.supplierId, name: `${args.supplierId} name` }
          : { id: 'name-first', name: 'First Name Ltd' },
      ],
    },
  },
});

const report = args => convert_data(response(args)).data.supplierResponses;
const summary = report =>
  report.suppliers.map(s => [s.supplierName, s.quotes.map(q => `${q.lineNumber} ${q.manufacturer}`)]);

describe("OMS-REG-PRCM-EVL-10.1: All Suppliers' Responses is one of a tender's reports", () => {
  it('is a TENDER report reading the quotes through tenderQuotes', () => {
    expect(manifest.context).toBe('TENDER');
    expect(manifest.code).toBe('tender-all-suppliers-responses');
    expect(manifest.name).toBe("All Suppliers' Responses");
    const query = readFileSync(join(__dirname, '../../../src/query.graphql'), 'utf8');
    expect(query).toMatch(/\btenderQuotes\(storeId: \$storeId, tenderId: \$dataId\)/);
    expect(query).toMatch(/\btenderSuppliers\(storeId: \$storeId, tenderId: \$dataId\)/);
  });
});

describe('OMS-REG-PRCM-EVL-10.2: each invited supplier with its response details, then its quotes', () => {
  it('lists each invited supplier by name, each followed by its quotes in line-number order', () => {
    expect(summary(report())).toEqual([
      ['Alpha Medical', ['1 Maker Ltd']],
      ['Bio Farma', []],
      ['Zeta Pharma', ['1 Acme Labs', '1 Zed Labs', '3 Maker Ltd']],
    ]);
  });

  it("starts each supplier with its response details and how many lines and quotes it sent", () => {
    const zeta = report().suppliers[2];
    expect(zeta).toMatchObject({
      supplierName: 'Zeta Pharma',
      dateSent: '2026-12-01',
      dateResponded: '2026-12-20',
      supplierReference: 'name-zeta-response',
      validUntilDate: '2027-06-30',
      linesQuoted: 2,
      quoteCount: 3,
    });
  });

  it('gives each quote its line, item and every detail of the quote, in its own currency', () => {
    const [alpha] = report().suppliers[0].quotes;
    expect(alpha).toEqual({
      lineNumber: 1,
      itemCode: 'AMX500',
      itemName: 'AMX500 item',
      supplierReference: 'q-a1-ref',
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
    expect(report().suppliers[2].quotes[0]).toMatchObject({ pricePerPackText: '4.50', currencyCode: 'EUR' });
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
      quote('q-0', 'ts-alpha', 1, 'AMX500', {
        manufacturer: 'Unlisted Labs',
        manufacturerName: 'Unlisted Labs',
      }),,
    ];
    expect(convert_data(input).data.supplierResponses.suppliers[0].quotes[0].manufacturer).toBe('Unlisted Labs');
  });

  it("starts with the tender's number, description and response deadline", () => {
    expect(report()).toMatchObject({
      number: 42,
      description: 'Essential medicines 2027',
      responseDeadlineDatetime: '2027-01-05T04:00:00+00:00',
    });
  });

  it('leaves the raw data out, so only the suppliers can print', () => {
    const data = convert_data(response()).data;
    expect(data.tenderSuppliers).toBeUndefined();
    expect(data.tenderQuotes).toBeUndefined();
    expect(data.names).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-10.3: an invited supplier with no quotes is listed, with "No quotes"', () => {
  it('lists Bio Farma, which sent no quotes, with none under it', () => {
    expect(report().suppliers[1]).toMatchObject({
      supplierName: 'Bio Farma',
      dateResponded: null,
      linesQuoted: 0,
      quoteCount: 0,
      quotes: [],
    });
  });

  it('reads "No quotes" for it in the template', () => {
    const template = readFileSync(join(__dirname, '../../../src/template.html'), 'utf8');
    expect(template).toMatch(/\{%- if supplier.quoteCount == 0 -%\}\s*\{\{ t\(k="report.no-quotes", f="No quotes"\) \}\}/);
  });
});

describe('OMS-REG-PRCM-EVL-10.4: for one supplier, only that supplier', () => {
  const properties = argumentSchema.definitions.SupplierResponseOptions.properties;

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

  it('lists only the chosen supplier and its quotes', () => {
    const one = report({ supplierId: 'name-zeta' });
    expect(summary(one)).toEqual([['Zeta Pharma', ['1 Acme Labs', '1 Zed Labs', '3 Maker Ltd']]]);
    expect(one.isOneSupplier).toBe(true);
    expect(one.supplierName).toBe('name-zeta name');
  });

  it('lists every invited supplier when none is chosen', () => {
    for (const args of [{}, { supplierId: null }, { supplierId: '' }]) {
      const all = report(args);
      expect(all.isOneSupplier).toBe(false);
      expect(all.suppliers).toHaveLength(3);
      expect(all.supplierName).toBe('');
    }
  });

  it("lists none for a supplier that isn't invited, and names it", () => {
    const none = report({ supplierId: 'name-nobody' });
    expect(none.suppliers).toEqual([]);
    expect(none.supplierName).toBe('name-nobody name');
  });
});
