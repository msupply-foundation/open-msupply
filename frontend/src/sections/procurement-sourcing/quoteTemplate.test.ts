import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import {
  quoteTemplateAction,
  supplierTemplateAction,
  type InvitedSupplier,
} from './invitedSuppliers';
import {
  canDownload,
  columnHeading,
  fetchQuoteTemplate,
  fetchTemplate,
  fileNameFromDisposition,
  firstSupplierId,
  GENERIC_TEMPLATE,
  genericFileName,
  genericTemplateUrl,
  previewRows,
  quoteTemplateUrl,
  respondBy,
  showsDraftNote,
  showsNoItems,
  supplierOptions,
  templateColumns,
  templateFileName,
  topBlock,
  type PreviewLine,
} from './quoteTemplate';

// The Quote template window and the download (spec/procurement/sourcing
// ui-surface SR6, SR3 header). The tests run in node, so `t` answers with the
// key; the English words are checked in the catalogue.

const en = commonEn as Record<string, string>;

const invited = (id: string, name: string, code: string): InvitedSupplier => ({
  id,
  addedBy: 'USER',
  dateSent: null,
  dateResponded: null,
  supplierReference: null,
  validUntilDate: null,
  supplierComment: null,
  notes: 'Only for staff',
  quotesFileName: null,
  quotesLoadedDatetime: null,
  canBeRemoved: true,
  supplier: {
    id: `name-${id}`,
    code,
    name,
    email: null,
    phone: null,
    hshId: null,
    hshCode: null,
    hshName: null,
    currency: null,
  },
  counts: {
    linesBid: 0,
    quotes: 0,
    preferred: 0,
    acceptable: 0,
    disqualified: 0,
  },
});

const ZED = invited('z', 'Zed Supplies', 'ZED03');
const ACME = invited('a', 'Acme Pharma', 'ACM01');
const BETA = invited('b', 'Beta Medical', 'BET02');

const TENDER = {
  __typename: 'TenderNode' as const,
  id: 'tender-1',
  number: 42,
  description: 'Antimalarials 2027',
  incoterm: 'CIF' as const,
  responseDeadlineDatetime: '2027-03-01T09:30:00+00:00',
};

const line = (lineNumber: number, extra: Partial<PreviewLine> = {}) => ({
  id: `line-${lineNumber}`,
  lineNumber,
  itemCode: `ITM${lineNumber}`,
  itemName: `Item ${lineNumber}`,
  productSpecifications: null,
  unitName: 'Tablet',
  packSize: 100,
  numberOfPacks: 10,
  totalQuantity: 1000,
  supplyConditions: null,
  ...extra,
});

const okResponse = (disposition: string | null) =>
  ({
    ok: true,
    status: 200,
    headers: new Headers(
      disposition ? { 'content-disposition': disposition } : {}
    ),
    blob: async () => new Blob(['xlsx']),
  }) as unknown as Response;

describe('OMS-REG-PRCM-SRC-06.1 a quote template is produced for the invited supplier chosen', () => {
  it('offers the generic template, then each invited supplier in name order, starting on the generic one', () => {
    expect(supplierOptions([ZED, ACME, BETA]).map(o => o.value)).toEqual([
      GENERIC_TEMPLATE,
      'a',
      'b',
      'z',
    ]);
    expect(firstSupplierId()).toBe(GENERIC_TEMPLATE);
    expect(en['tender.sourcing.for-supplier']).toBe('For supplier');
  });

  it('downloads the chosen supplier’s template, with the session cookie', async () => {
    const fetcher = vi.fn(async () => okResponse(null));
    await fetchQuoteTemplate('store-1', BETA.id, 'fallback.xlsx', fetcher);
    expect(fetcher).toHaveBeenCalledWith(quoteTemplateUrl('store-1', 'b'), {
      credentials: 'same-origin',
    });
  });

  it('says what went wrong when the server refuses', async () => {
    const fetcher = vi.fn(
      async () => ({ ok: false, status: 404 }) as unknown as Response
    );
    expect(
      await fetchQuoteTemplate('store-1', 'gone', 'f.xlsx', fetcher)
    ).toEqual({ kind: 'error', message: 'HTTP 404' });
    const offline = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await fetchQuoteTemplate('store-1', 'b', 'f.xlsx', offline)).toEqual(
      { kind: 'error', message: 'offline' }
    );
  });

  it('shows the chosen supplier in the preview’s top block', () => {
    const block = topBlock('Central Medical Store', TENDER, BETA);
    expect(block.organisation).toBe('Central Medical Store');
    expect(block.rows).toEqual([
      { label: 'Tender', value: '42 Antimalarials 2027' },
      { label: 'Supplier', value: 'BET02 Beta Medical' },
      { label: 'Respond by', value: respondBy('2027-03-01T09:30:00Z') },
      { label: 'Incoterm', value: 'tender.plan.incoterm-cif' },
      { label: 'Tender ID', value: 'tender-1' },
      { label: 'Supplier ID', value: 'b' },
    ]);
    expect(en['tender.plan.incoterm-cif']).toBe(
      'CIF (Cost, Insurance and Freight)'
    );
  });

  it('OMS-REG-PRCM-SRC-06.18 writes Respond by in the user’s time zone, with its offset from UTC', () => {
    const LA = 'America/Los_Angeles';
    // Standard time (UTC-8) on 1 March; daylight time (UTC-7) in summer, when
    // 03:00 UTC is still the day before.
    expect(respondBy('2027-03-01T09:30:00Z', LA)).toBe(
      '2027-03-01 01:30 (UTC-08:00)'
    );
    expect(respondBy('2027-08-01T03:00:00Z', LA)).toBe(
      '2027-07-31 20:00 (UTC-07:00)'
    );
    // Auckland's daylight time (UTC+13) runs past 31 March.
    expect(respondBy('2027-03-31T17:00:00Z', 'Pacific/Auckland')).toBe(
      '2027-04-01 06:00 (UTC+13:00)'
    );
    expect(respondBy('2027-03-31T17:00:00Z', 'UTC')).toBe(
      '2027-03-31 17:00 (UTC+00:00)'
    );
    expect(respondBy(null)).toBe('');
  });

  it('OMS-REG-PRCM-SRC-06.18 sends the user’s time zone with the download', () => {
    expect(quoteTemplateUrl('store 1', 'z', 'Pacific/Auckland')).toBe(
      '/tender_quote_template/store%201/z?timezone=Pacific%2FAuckland'
    );
  });

  it('previews one row per tender line, in line-number order', () => {
    expect(
      previewRows([line(3), line(1), line(2)]).map(l => l.lineNumber)
    ).toEqual([1, 2, 3]);
  });

  it('previews the columns in the template’s order, required ones marked', () => {
    const headings = templateColumns('CIF').map(columnHeading);
    expect(headings).toEqual([
      'Line ID',
      'Line',
      'Code',
      'Item',
      'Specifications',
      'Unit',
      'Requested pack size',
      'Requested packs',
      'Requested total',
      'Supply conditions',
      'Supplier identifier',
      'Offered number of packs *',
      'Offered pack size *',
      'Price per pack (CIF) *',
      'Currency *',
      'Product expiry / shelf life after manufacture *',
      'Manufacturer *',
      'Product brand / trade name',
      'Country of origin',
      'Manufacturer lead time (weeks) *',
      'Delivery time (weeks) *',
      'Delivery method *',
      'Lead time comment',
      'Comments',
    ]);
  });

  it('fills the tender’s columns from the line and leaves the supplier’s blank', () => {
    const row = line(1, {
      productSpecifications: '500 mg',
      supplyConditions: 'Cold chain',
    });
    expect(
      templateColumns('CIF').map(column => column.value?.(row) ?? '')
    ).toEqual([
      'line-1',
      '1',
      'ITM1',
      'Item 1',
      '500 mg',
      'Tablet',
      '100',
      '10',
      '1000',
      'Cold chain',
      ...Array(14).fill(''),
    ]);
  });

  it('leaves Specifications blank while the line has none kept', () => {
    const specifications = templateColumns(null)[4];
    expect(specifications.heading).toBe('Specifications');
    expect(specifications.value?.(line(1))).toBe('');
  });
});

describe('OMS-REG-PRCM-SRC-06.13 the file is named for the tender and the supplier, with DRAFT in Planning', () => {
  it('names a draft and a confirmed template', () => {
    expect(templateFileName(42, 'SUP01', true)).toBe(
      'tender.sourcing.template-file-name-draft'
    );
    expect(templateFileName(42, 'SUP01', false)).toBe(
      'tender.sourcing.template-file-name'
    );
    expect(en['tender.sourcing.template-file-name-draft']).toBe(
      '{{number}}-{{code}} quote template DRAFT.xlsx'
    );
    expect(en['tender.sourcing.template-file-name']).toBe(
      '{{number}}-{{code}} quote template.xlsx'
    );
  });

  it('saves the file under the name the server gives it', async () => {
    const fetcher = vi.fn(async () =>
      okResponse('attachment; filename="42-SUP01 quote template DRAFT.xlsx"')
    );
    expect(
      await fetchQuoteTemplate('store-1', 'a', 'fallback.xlsx', fetcher)
    ).toMatchObject({
      kind: 'success',
      fileName: '42-SUP01 quote template DRAFT.xlsx',
    });
  });

  it('reads an encoded name, and falls back to the spec’d one without any', () => {
    expect(
      fileNameFromDisposition(
        "attachment; filename*=UTF-8''42-%C3%89TS%20quote%20template.xlsx",
        'f'
      )
    ).toBe('42-ÉTS quote template.xlsx');
    expect(fileNameFromDisposition(null, '42-SUP01 quote template.xlsx')).toBe(
      '42-SUP01 quote template.xlsx'
    );
    expect(fileNameFromDisposition('attachment', 'fallback')).toBe('fallback');
  });
});

describe('OMS-REG-PRCM-SRC-06.17 in Planning, the window says the template is marked DRAFT until the tender is confirmed', () => {
  it('shows the note in Planning only', () => {
    expect(showsDraftNote('PLANNING')).toBe(true);
    for (const status of [
      'CONFIRMED',
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
      'FINALISED',
    ] as const)
      expect(showsDraftNote(status)).toBe(false);
    expect(en['tender.sourcing.template-draft-note']).toBe(
      'Marked DRAFT until the tender is confirmed.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-06.12 Download is disabled with no lines or no supplier', () => {
  it('needs a supplier chosen and a line', () => {
    expect(canDownload('a', 2)).toBe(true);
    expect(canDownload('a', 0)).toBe(false);
    expect(canDownload(undefined, 2)).toBe(false);
    expect(canDownload('a', undefined)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-06.19 the window offers the generic template, for any supplier', () => {
  it('reads "All suppliers (generic)" and needs no invited supplier', () => {
    expect(supplierOptions([])).toEqual([
      { value: GENERIC_TEMPLATE, label: 'tender.sourcing.template-generic' },
    ]);
    expect(en['tender.sourcing.template-generic']).toBe(
      'All suppliers (generic)'
    );
    expect(canDownload(GENERIC_TEMPLATE, 2)).toBe(true);
  });

  it('downloads it from the tender’s generic route', async () => {
    expect(genericTemplateUrl('store-1', 'tender 1', 'Pacific/Auckland')).toBe(
      '/tender_quote_template/store-1/generic/tender%201?timezone=Pacific%2FAuckland'
    );
    const fetcher = vi.fn(async () => okResponse(null));
    await fetchTemplate(genericTemplateUrl('store-1', 't'), 'f.xlsx', fetcher);
    expect(fetcher).toHaveBeenCalledWith(genericTemplateUrl('store-1', 't'), {
      credentials: 'same-origin',
    });
    expect(genericFileName(42, true)).toBe(
      'tender.sourcing.template-generic-file-name-draft'
    );
  });

  it('previews "Filled in by the supplier" and the generic Supplier ID', () => {
    const block = topBlock(
      'Org',
      {
        __typename: 'TenderNode',
        id: 't1',
        number: 42,
        description: 'Gloves',
        incoterm: null,
        responseDeadlineDatetime: null,
      },
      undefined
    );
    expect(block.rows.find(row => row.label === 'Supplier')?.value).toBe(
      'Filled in by the supplier'
    );
    expect(block.rows.find(row => row.label === 'Supplier ID')?.value).toBe(
      GENERIC_TEMPLATE
    );
  });
});

describe('OMS-REG-PRCM-SRC-06.20 with no items the window says so, in place of the preview', () => {
  it('shows "No items yet" at 0 lines only', () => {
    expect(showsNoItems(0)).toBe(true);
    expect(showsNoItems(2)).toBe(false);
    expect(showsNoItems(undefined)).toBe(false);
    expect(en['tender.sourcing.template-no-items']).toBe(
      "No items yet. The template lists the tender's items, so add them on Items first."
    );
  });
});

describe('OMS-REG-PRCM-SRC-06.15 a quote template can be produced for a finalised tender', () => {
  it('offers Quote template and Download at Finalised, with no DRAFT', () => {
    expect(quoteTemplateAction('OTHER').shown).toBe(true);
    expect(quoteTemplateAction('OTHER').disabledReason).toBeUndefined();
    expect(canDownload('a', 3)).toBe(true);
    expect(showsDraftNote('FINALISED')).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-06.16 the supplier window’s Quote template downloads that supplier’s template', () => {
  it('downloads the opened supplier’s template', async () => {
    const fetcher = vi.fn(async () => okResponse(null));
    const fetched = await fetchQuoteTemplate(
      'store-1',
      ZED.id,
      templateFileName(42, ZED.supplier.code, false),
      fetcher
    );
    expect(fetcher).toHaveBeenCalledWith(quoteTemplateUrl('store-1', 'z'), {
      credentials: 'same-origin',
    });
    expect(fetched).toMatchObject({
      kind: 'success',
      fileName: 'tender.sourcing.template-file-name',
    });
  });

  it('is disabled with "Add items first." while the tender has no lines', () => {
    expect(supplierTemplateAction(0).disabledReason).toBe(
      'tender.sourcing.quote-template-no-lines'
    );
  });
});

describe('OMS-REG-PRCM-PLN-01.19 a supplier’s quote template doesn’t include the notes', () => {
  const STAFF_ONLY = /\bnotes?\b|internal|estimated/i;

  it('previews no staff-only column', () => {
    for (const column of templateColumns('CIF'))
      expect(column.heading).not.toMatch(STAFF_ONLY);
  });

  it('previews neither the tender’s nor the supplier’s notes', () => {
    const shown = JSON.stringify(topBlock('Store', TENDER, ACME));
    expect(shown).not.toContain('Only for staff');
  });

  it('reads no staff-only field for the preview', () => {
    const document = readFileSync(
      new URL('./tenderSuppliers.graphql', import.meta.url),
      'utf8'
    );
    const preview = document.slice(
      document.indexOf('query tenderQuoteTemplatePreview'),
      document.indexOf('fragment InvitableSupplierRow')
    );
    expect(preview).toContain('tenderLines');
    for (const field of ['notes', 'internalComment', 'estimatedPricePerUnit'])
      expect(preview).not.toContain(field);
  });
});
