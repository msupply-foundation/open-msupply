import { describe, expect, it, vi } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import {
  documentRows,
  ownedDocumentsVariables,
  tenderDocumentUploadUrl,
} from '../procurement/documents/tenderDocuments';
import type { TenderStatus } from './invitedSuppliers';
import { quoteDocumentAccess, supplierDocumentAccess } from './sourceDocuments';
import {
  quoteColumns,
  supplierDocumentCount,
  type SupplierDocument,
} from './supplierQuotes';

// Documents on the Source tab (spec/procurement/sourcing ui-surface SR3
// Documents tab, SR4 Photos and attachments; rules § documents on the Source
// tab, § editing by status).

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join('|')})` : key,
}));

const en = commonEn as Record<string, string>;

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

const version = (id: string, fileName = 'letter.pdf') => ({
  id,
  fileName,
  createdDatetime: '2027-03-01T10:00:00Z',
  totalBytes: 2048,
  user: { username: 'officer' },
});

// One owner's documents for a purpose, as `tenderOwnedDocuments` reads them.
const owned = (id: string) => ({ id, versions: [version(`${id}-v1`)] });

describe('OMS-REG-PRCM-SRC-09.1 uploading a document to an invited supplier during Evaluation succeeds', () => {
  it('offers the upload area on the Documents tab during Evaluation', () => {
    expect(supplierDocumentAccess('EVALUATION', true).canUpload).toBe(true);
  });

  it("uploads to the supplier's documents, naming the supplier", () => {
    expect(
      tenderDocumentUploadUrl('store-a', 'tender-1', 'FROM_SUPPLIER', {
        kind: 'supplier',
        tenderSupplierId: 'ts-1',
      })
    ).toBe('/tender_documents/store-a/tender-1/FROM_SUPPLIER?ownerId=ts-1');
  });

  it("uploads the tender's own documents as before, with no owner", () => {
    expect(tenderDocumentUploadUrl('store-a', 'tender-1', 'INTERNAL')).toBe(
      '/tender_documents/store-a/tender-1/INTERNAL'
    );
  });
});

describe('OMS-REG-PRCM-SRC-09.2 uploading a document to an invited supplier at Negotiation & Award succeeds', () => {
  it('offers the upload area at every status before Finalised', () => {
    expect(
      STATUSES.filter(status => supplierDocumentAccess(status, true).canUpload)
    ).toEqual(STATUSES.slice(0, -1));
  });

  it('needs the "create and edit tenders" ability', () => {
    expect(
      supplierDocumentAccess('NEGOTIATION_AND_AWARD', false).canUpload
    ).toBe(false);
  });
});

describe("OMS-REG-PRCM-SRC-09.3 removing a version of a supplier's document at Negotiation & Award succeeds", () => {
  it('offers each version its remove action at Negotiation & Award', () => {
    const access = supplierDocumentAccess('NEGOTIATION_AND_AWARD', true);
    expect(access.canRemove).toBe(true);
    const [row] = documentRows(
      [{ id: 'd-1', versions: [version('v-1'), version('v-2')] }],
      { canRemove: access.canRemove }
    );
    expect(row?.canDelete).toBe(true);
    expect(row?.previousVersions?.[0]?.canDelete).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-09.4 uploading a photo or attachment to a quote during Evaluation succeeds', () => {
  it('offers the upload area in the quote window during Evaluation', () => {
    expect(quoteDocumentAccess('EVALUATION', true)).toEqual({
      canUpload: true,
      canRemove: true,
    });
  });

  it("uploads to the quote's photos and attachments, naming the quote", () => {
    expect(
      tenderDocumentUploadUrl('store-a', 'tender-1', 'ITEM_SPECIFIC', {
        kind: 'quote',
        tenderQuoteId: 'q-1',
      })
    ).toBe('/tender_documents/store-a/tender-1/ITEM_SPECIFIC?ownerId=q-1');
  });

  it('is open only while quotes exist and the tender is not finalised', () => {
    expect(
      STATUSES.filter(status => quoteDocumentAccess(status, true).canUpload)
    ).toEqual(['RESPONSES_RECEIVED', 'EVALUATION', 'NEGOTIATION_AND_AWARD']);
    expect(quoteDocumentAccess('EVALUATION', false).canUpload).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-09.5 uploading a document to an invited supplier of a finalised tender is rejected', () => {
  it('offers no upload area or remove action once finalised', () => {
    expect(supplierDocumentAccess('FINALISED', true)).toEqual({
      canUpload: false,
      canRemove: false,
    });
  });
});

describe('OMS-REG-PRCM-SRC-09.9 uploading a photo or attachment to a quote of a finalised tender is rejected', () => {
  it('offers no upload area or remove action once finalised', () => {
    expect(quoteDocumentAccess('FINALISED', true)).toEqual({
      canUpload: false,
      canRemove: false,
    });
  });
});

describe("OMS-REG-PRCM-SRC-09.6 a supplier's documents are listed on its supplier window's Documents tab", () => {
  it("reads only the supplier's documents, not every supplier's", () => {
    expect(
      ownedDocumentsVariables('store-1', 'tender-1', 'FROM_SUPPLIER', {
        kind: 'supplier',
        tenderSupplierId: 'ts-1',
      })
    ).toEqual({
      storeId: 'store-1',
      id: 'tender-1',
      purpose: 'FROM_SUPPLIER',
      tenderSupplierId: 'ts-1',
    });
  });

  it('lists one row per document the server returns, newest version first', () => {
    const letter = {
      id: 'letter',
      versions: [version('letter-v1'), version('letter-v2')],
    };
    const rows = documentRows([letter, owned('catalogue')], {
      canRemove: true,
    });
    expect(rows.map(row => [row.id, row.version])).toEqual([
      ['letter-v2', 2],
      ['catalogue-v1', 1],
    ]);
    const earlier = rows[0]?.previousVersions ?? [];
    expect(earlier.map(row => [row.id, row.version])).toEqual([
      ['letter-v1', 1],
    ]);
  });

  it('says what goes there when there are none', () => {
    expect(en['tender.sourcing.supplier-documents-empty']).toBe(
      'Quote letters, company certificates, catalogues. Documents for one quote go on that quote.'
    );
  });

  it("counts the supplier's documents on the tab, but not its quotes' photos", () => {
    const supplierDocuments: SupplierDocument[] = [
      { id: 'd-1', purpose: 'FROM_SUPPLIER', versions: [version('v-1')] },
      {
        id: 'd-2',
        purpose: 'RETURNED_QUOTE_TEMPLATE',
        versions: [version('v-2', 'template.xlsx')],
      },
      {
        id: 'd-3',
        purpose: 'ITEM_SPECIFIC',
        versions: [version('v-3', 'coa.pdf')],
      },
    ];
    expect(supplierDocumentCount(supplierDocuments)).toBe(2);
  });
});

describe("OMS-REG-PRCM-SRC-09.7 a quote's photos and attachments are listed in its quote window", () => {
  it("reads only the quote's photos and attachments, not every quote's", () => {
    expect(
      ownedDocumentsVariables('store-1', 'tender-1', 'ITEM_SPECIFIC', {
        kind: 'quote',
        tenderQuoteId: 'q-1',
      })
    ).toEqual({
      storeId: 'store-1',
      id: 'tender-1',
      purpose: 'ITEM_SPECIFIC',
      tenderQuoteId: 'q-1',
    });
  });

  it('lists one row per document the server returns', () => {
    expect(
      documentRows([owned('coa'), owned('sds')], { canRemove: false }).map(
        row => row.id
      )
    ).toEqual(['coa-v1', 'sds-v1']);
  });

  it('heads them "Photos and attachments", saying what goes there', () => {
    expect(en['tender.sourcing.photos-and-attachments']).toBe(
      'Photos and attachments'
    );
    expect(en['tender.sourcing.photos-empty']).toBe(
      'Certificates of analysis, product photos, safety data sheets.'
    );
  });
});

describe("OMS-REG-PRCM-SRC-09.8 the supplier window's quotes table shows how many documents each quote has", () => {
  it('has a Documents column with the count', () => {
    const column = quoteColumns().find(c => c.id === 'documentCount');
    expect(column?.header).toBe('label.documents');
    expect(
      column?.value({
        lineNumber: 1,
        itemName: 'Paracetamol',
        offeredNumberOfPacks: 1,
        offeredPackSize: 1,
        pricePerPack: 1,
        currencyCode: 'USD',
        manufacturer: 'Acme',
        shelfLife: '2 years',
        documentCount: 3,
      })
    ).toBe('3');
  });
});
