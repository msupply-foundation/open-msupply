import { describe, expect, it, vi } from 'vitest';
import { localisedDateTime } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import { quotedAmount } from '../procurement-evaluation/quotedAmount';
import { windowTabs } from './supplierDetails';
import {
  quoteColumns,
  returnedTemplateCaption,
  returnedTemplateRows,
  supplierDocumentCount,
  supplierDocumentsFrom,
  supplierQuotesFrom,
  type SupplierDocument,
  type QuoteTableRow,
  type SupplierQuote,
} from './supplierQuotes';

// The supplier window's Quotes and Documents tabs (spec/procurement/sourcing
// ui-surface SR3). `t` answers with the key and the values it was given; the
// English words are checked in the catalogue.

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
}));

const en = commonEn as Record<string, string>;

// The read's error variant, which the generated type leaves out because the
// document selects only the connector's fields.
const nodeError = <T>(): T =>
  ({ __typename: 'RecordNotFound', description: 'Not found' }) as unknown as T;

const quote = (extra: Partial<SupplierQuote> = {}): SupplierQuote => ({
  id: 'q-1',
  tenderSupplierId: 'ts-1',
  supplierName: 'Acme Pharma',
  tenderLineId: 'line-3',
  lineNumber: 3,
  itemCode: 'AMOX500',
  itemName: 'Amoxicillin 500mg',
  supplierReference: null,
  offeredNumberOfPacks: 1200,
  offeredPackSize: 10,
  pricePerPack: 2.5,
  currencyId: 'usd',
  currencyCode: 'USD',
  shelfLife: '24 months',
  // As the supplier wrote it, linked to open mSupply's manufacturer Acme.
  manufacturer: 'ACME',
  manufacturerName: 'Acme',
  deliveryTime: '12 weeks',
  deliveryMethod: 'SEA',
  supplierComment: null,
  evaluationOutcome: 'NOT_EVALUATED',
  changeReason: null,
  documentCount: 2,
  isFromHsh: false,
  ...extra,
});

const version = (id: string, createdDatetime: string) => ({
  id,
  fileName: 'T12-SUP01 quote template.xlsx',
  createdDatetime,
  totalBytes: 2048,
  user: { username: 'admin' },
});

const document = (
  id: string,
  purpose: SupplierDocument['purpose'],
  versions: SupplierDocument['versions']
): SupplierDocument => ({ id, purpose, versions });

describe('OMS-REG-PRCM-05.18 a user with "view suppliers\' quotes" can see a tender\'s quotes', () => {
  it('shows the Quotes and Documents tabs only with the ability', () => {
    expect(windowTabs(2, true, 1).map(tab => tab.value)).toEqual([
      'details',
      'quotes',
      'documents',
    ]);
    expect(windowTabs(2, false, 1).map(tab => tab.value)).toEqual(['details']);
  });

  it('lists the quotes the read returns, and none for a node error', () => {
    expect(
      supplierQuotesFrom({
        __typename: 'TenderQuoteConnector',
        totalCount: 1,
        nodes: [quote()],
      })
    ).toEqual([quote()]);
    expect(
      supplierQuotesFrom(nodeError<Parameters<typeof supplierQuotesFrom>[0]>())
    ).toEqual([]);
  });
});

describe("the Quotes tab lists the supplier's quotes with every detail", () => {
  it('has the columns in order', () => {
    expect(quoteColumns().map(column => column.header)).toEqual([
      'label.line-number',
      'label.item',
      'label.number-of-packs',
      'label.pack-size',
      'label.price-per-pack',
      'label.manufacturer',
      'tender.quote.shelf-life',
      'label.documents',
    ]);
    expect(en['tender.quote.shelf-life']).toBe('Shelf life');
  });

  it("shows each detail, the price in the quote's currency", () => {
    const values = Object.fromEntries(
      quoteColumns().map(column => [column.id, column.value(quote())])
    );
    expect(values).toMatchObject({
      lineNumber: '3',
      itemName: 'Amoxicillin 500mg',
      pricePerPack: quotedAmount(2.5, 'USD', 6),
      manufacturer: 'Acme',
      shelfLife: '24 months',
      documentCount: '2',
    });
    expect(values.numberOfPacks).toMatch(/1.?200/);
    expect(values.packSize).toBe('10');
  });

  it("shows a kept quote's manufacturer by its name in open mSupply, or as the supplier wrote it when it isn't linked", () => {
    const manufacturer = (row: QuoteTableRow) =>
      quoteColumns()
        .find(column => column.id === 'manufacturer')
        ?.value(row);
    expect(manufacturer(quote())).toBe('Acme');
    expect(
      manufacturer(
        quote({ manufacturer: 'Zeta Pharma', manufacturerName: 'Zeta Pharma' })
      )
    ).toBe('Zeta Pharma');
  });

  it('shows a quote from a file being checked with the manufacturer as the supplier wrote it', () => {
    const fromFile: QuoteTableRow = {
      ...quote({ manufacturer: 'Zeta Pharma' }),
    };
    delete fromFile.manufacturerName;
    expect(
      quoteColumns()
        .find(column => column.id === 'manufacturer')
        ?.value(fromFile)
    ).toBe('Zeta Pharma');
  });

  it("tells an AUD and a USD quote apart, and keeps a price's places", () => {
    const price = (pricePerPack: number, currencyCode: string) =>
      quoteColumns('USD')
        .find(column => column.id === 'pricePerPack')
        ?.value(quote({ pricePerPack, currencyCode }));
    expect(price(2.2, 'AUD')).toBe(`${quotedAmount(2.2, 'AUD', 6)} AUD`);
    expect(price(2.2, 'USD')).toBe(quotedAmount(2.2, 'USD', 6));
    expect(price(0.0045, 'USD')).toContain('0.0045');
  });

  it('leaves Documents blank for a row still to be loaded', () => {
    const { documentCount: _none, ...fromFile } = quote();
    const column = quoteColumns().find(c => c.id === 'documentCount');
    expect(column?.value(fromFile)).toBe('');
  });

  it('shows the number of quotes on the tab', () => {
    expect(
      windowTabs(12, true).find(tab => tab.value === 'quotes')?.label
    ).toBe('tender.quote.quotes-count(12)');
  });
});

describe("OMS-REG-PRCM-SRC-07.20 the loaded file is kept among the supplier's returned quote templates", () => {
  const documents = [
    document('d-1', 'FROM_SUPPLIER', [version('v-1', '2027-03-01T10:00:00Z')]),
    document('d-2', 'RETURNED_QUOTE_TEMPLATE', [
      version('v-2', '2027-03-02T10:00:00Z'),
      version('v-3', '2027-03-05T10:00:00Z'),
    ]),
  ];

  it('lists only the returned quote templates, newest version on the row', () => {
    const rows = returnedTemplateRows(documents);
    expect(rows.map(row => row.id)).toEqual(['v-3']);
    expect(rows[0]?.version).toBe(2);
    expect(rows[0]?.previousVersions?.map(row => row.id)).toEqual(['v-2']);
    expect(rows[0]?.url).toBe('/sync_files/tender_document/d-2/v-3');
  });

  it('offers no remove, since only loading adds to it', () => {
    const rows = returnedTemplateRows(documents);
    expect(rows[0]?.canDelete).toBe(false);
    expect(rows[0]?.previousVersions?.[0]?.canDelete).toBe(false);
  });

  it('is not shown while there are none', () => {
    expect(returnedTemplateRows([documents[0]!])).toEqual([]);
  });

  it("counts the supplier's documents and returned templates on the Documents tab", () => {
    expect(supplierDocumentCount(documents)).toBe(2);
    expect(
      supplierDocumentCount([
        ...documents,
        document('d-3', 'FROM_SUPPLIER', []),
      ])
    ).toBe(2);
    expect(
      windowTabs(0, true, 2).find(tab => tab.value === 'documents')?.label
    ).toBe('tender.evaluation.documents-count(2)');
    expect(en['tender.evaluation.documents-count']).toBe(
      'Documents ({{count}})'
    );
  });

  it('reads the documents the read returns, and none for a node error', () => {
    expect(
      supplierDocumentsFrom({
        __typename: 'TenderDocumentConnector',
        nodes: documents,
      })
    ).toEqual(documents);
    expect(
      supplierDocumentsFrom(
        nodeError<Parameters<typeof supplierDocumentsFrom>[0]>()
      )
    ).toEqual([]);
  });

  it('heads the panel "Returned quote templates"', () => {
    expect(en['tender.sourcing.returned-templates']).toBe(
      'Returned quote templates'
    );
  });
});

describe('OMS-REG-PRCM-SRC-07.26 each returned quote template reads "Quotes loaded from this file" with when', () => {
  it("reads the version's upload time as when the quotes were loaded", () => {
    const at = '2027-03-05T10:00:00Z';
    expect(returnedTemplateCaption({ createdDatetime: at })).toBe(
      `tender.sourcing.returned-template-version(${localisedDateTime(at)})`
    );
    expect(en['tender.sourcing.returned-template-version']).toBe(
      'Quotes loaded from this file {{datetime}}'
    );
  });

  it('shows that in place of the upload date on every version', () => {
    const first = '2027-03-02T10:00:00Z';
    const second = '2027-03-05T10:00:00Z';
    const [row] = returnedTemplateRows([
      document('d-2', 'RETURNED_QUOTE_TEMPLATE', [
        version('v-2', first),
        version('v-3', second),
      ]),
    ]);
    expect(row?.caption).toBe(
      `tender.sourcing.returned-template-version(${localisedDateTime(second)})`
    );
    expect(row?.previousVersions?.[0]?.caption).toBe(
      `tender.sourcing.returned-template-version(${localisedDateTime(first)})`
    );
  });
});
