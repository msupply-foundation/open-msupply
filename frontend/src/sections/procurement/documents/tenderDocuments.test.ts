import { describe, expect, it } from 'vitest';
import {
  documentRows,
  tenderDocumentUploadUrl,
  tenderDocumentUrl,
} from './tenderDocuments';

const version = (id: string, fileName: string, at: string, user = 'ann') => ({
  id,
  fileName,
  createdDatetime: at,
  totalBytes: 100,
  user: { username: user },
});

const TERMS = { id: 'doc-terms' };

describe('OMS-REG-PRCM-07.1 uploading a document creates it with version 1', () => {
  it('numbers a single version 1, with no earlier versions', () => {
    const [row] = documentRows(
      [
        {
          ...TERMS,
          versions: [version('v1', 'terms.pdf', '2026-03-01T09:00Z')],
        },
      ],
      { canRemove: true }
    );
    expect(row?.version).toBe(1);
    expect(row?.previousVersions).toEqual([]);
  });
});

describe('OMS-REG-PRCM-07.2 / 07.3 a same-named upload is the next version, earlier ones still listed', () => {
  const doc = {
    ...TERMS,
    versions: [
      version('v1', 'terms.pdf', '2026-03-01T09:00Z', 'ann'),
      version('v2', 'terms.pdf', '2026-03-02T09:00Z', 'bob'),
      version('v3', 'terms.pdf', '2026-03-03T09:00Z', 'cat'),
    ],
  };

  it('shows the newest version as the row, numbered by position', () => {
    const [row] = documentRows([doc], { canRemove: true });
    expect(row?.id).toBe('v3');
    expect(row?.version).toBe(3);
    expect(row?.uploadedBy).toBe('cat');
  });

  it('lists every earlier version beneath, newest first, each numbered', () => {
    const [row] = documentRows([doc], { canRemove: true });
    expect(row?.previousVersions?.map(v => [v.id, v.version])).toEqual([
      ['v2', 2],
      ['v1', 1],
    ]);
  });
});

describe('OMS-REG-PRCM-07.4 each version shows its file name, upload time and uploader', () => {
  it("carries each version's own name, moment and uploader", () => {
    const [row] = documentRows(
      [
        {
          ...TERMS,
          versions: [
            version('v1', 'terms.pdf', '2026-03-01T09:00Z', 'ann'),
            version('v2', 'terms.pdf', '2026-03-02T09:00Z', 'bob'),
          ],
        },
      ],
      { canRemove: true }
    );
    expect(row).toMatchObject({
      fileName: 'terms.pdf',
      createdDatetime: '2026-03-02T09:00Z',
      uploadedBy: 'bob',
    });
    expect(row?.previousVersions?.[0]).toMatchObject({
      fileName: 'terms.pdf',
      createdDatetime: '2026-03-01T09:00Z',
      uploadedBy: 'ann',
    });
  });
});

describe('OMS-REG-PRCM-07.5 any version can be downloaded', () => {
  it("builds each version's download URL from the document and the version", () => {
    expect(tenderDocumentUrl('doc-terms', 'v1')).toBe(
      '/sync_files/tender_document/doc-terms/v1'
    );
    const [row] = documentRows(
      [
        {
          ...TERMS,
          versions: [
            version('v1', 'terms.pdf', '2026-03-01T09:00Z'),
            version('v2', 'terms.pdf', '2026-03-02T09:00Z'),
          ],
        },
      ],
      { canRemove: true }
    );
    expect(row?.url).toBe('/sync_files/tender_document/doc-terms/v2');
    expect(row?.previousVersions?.[0]?.url).toBe(
      '/sync_files/tender_document/doc-terms/v1'
    );
  });
});

describe('OMS-REG-PRCM-07.6 / 07.7 / 07.8 / 07.10 removed versions are not shown or counted', () => {
  it('numbers by position in what the server still lists', () => {
    // v2 removed: the server's list holds v1 and v3, so v3 is version 2.
    const [row] = documentRows(
      [
        {
          ...TERMS,
          versions: [
            version('v1', 'terms.pdf', '2026-03-01T09:00Z'),
            version('v3', 'terms.pdf', '2026-03-03T09:00Z'),
          ],
        },
      ],
      { canRemove: true }
    );
    expect(row?.id).toBe('v3');
    expect(row?.version).toBe(2);
    expect(row?.previousVersions?.map(v => v.version)).toEqual([1]);
  });

  it('makes the highest remaining version the latest after the latest is removed', () => {
    const [row] = documentRows(
      [
        {
          ...TERMS,
          versions: [version('v1', 'terms.pdf', '2026-03-01T09:00Z')],
        },
      ],
      { canRemove: true }
    );
    expect(row?.id).toBe('v1');
    expect(row?.version).toBe(1);
  });

  it('shows no row for a document with no versions left', () => {
    expect(
      documentRows([{ ...TERMS, versions: [] }], { canRemove: true })
    ).toEqual([]);
  });

  it('keeps separate documents as separate rows', () => {
    const rows = documentRows(
      [
        { id: 'a', versions: [version('a1', 'a.pdf', '2026-03-01T09:00Z')] },
        { id: 'b', versions: [version('b1', 'b.pdf', '2026-03-01T10:00Z')] },
      ],
      { canRemove: true }
    );
    expect(rows.map(r => r.fileName)).toEqual(['a.pdf', 'b.pdf']);
  });
});

describe('OMS-REG-PRCM-07.15 uploading and removing need the create-and-edit ability', () => {
  it('offers remove on a version only when the panel allows removal', () => {
    const doc = {
      ...TERMS,
      versions: [
        version('v1', 'terms.pdf', '2026-03-01T09:00Z'),
        version('v2', 'terms.pdf', '2026-03-02T09:00Z'),
      ],
    };
    const [allowed] = documentRows([doc], { canRemove: true });
    expect(allowed?.canDelete).toBe(true);
    expect(allowed?.previousVersions?.[0]?.canDelete).toBe(true);
    const [denied] = documentRows([doc], { canRemove: false });
    expect(denied?.canDelete).toBe(false);
    expect(denied?.previousVersions?.[0]?.canDelete).toBe(false);
  });

  it('uploads to /tender_documents/{store}/{tender}/{purpose}', () => {
    expect(tenderDocumentUploadUrl('s1', 't1', 'FOR_SUPPLIERS')).toBe(
      '/tender_documents/s1/t1/FOR_SUPPLIERS'
    );
  });
});
