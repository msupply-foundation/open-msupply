import { describe, expect, it } from 'vitest';
import { localisedDateTime } from '@/intl';
import {
  documentRows,
  panelEmptyText,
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

const THREE_VERSIONS = {
  ...TERMS,
  versions: [
    version('v1', 'terms.pdf', '2026-03-01T09:00Z', 'ann'),
    version('v2', 'terms.pdf', '2026-03-02T09:00Z', 'bob'),
    version('v3', 'terms.pdf', '2026-03-03T09:00Z', 'cat'),
  ],
};

describe('OMS-REG-PRCM-07.2 a same-named upload adds the next version of that document', () => {
  it('shows the newest version as the row, numbered by position', () => {
    const [row] = documentRows([THREE_VERSIONS], { canRemove: true });
    expect(row?.id).toBe('v3');
    expect(row?.version).toBe(3);
    expect(row?.uploadedBy).toBe('cat');
  });
});

describe("OMS-REG-PRCM-07.3 a document's earlier versions are still listed after a new version", () => {
  it('lists every earlier version beneath, newest first, each numbered', () => {
    const [row] = documentRows([THREE_VERSIONS], { canRemove: true });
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

  it("reads each version's upload as a date and a time, not the date alone", () => {
    const [row] = documentRows(
      [
        {
          ...TERMS,
          versions: [
            version('v1', 'terms.pdf', '2026-03-01T09:00:00Z'),
            version('v2', 'terms.pdf', '2026-03-01T09:00:02Z'),
          ],
        },
      ],
      { canRemove: true }
    );
    expect(row?.caption).toBe(localisedDateTime('2026-03-01T09:00:02Z'));
    expect(row?.previousVersions?.[0]?.caption).toBe(
      localisedDateTime('2026-03-01T09:00:00Z')
    );
    expect(row?.caption).toMatch(/\d{1,2}:\d{2}/);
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

describe("OMS-REG-PRCM-07.10 a removed version isn't shown and isn't counted in the version numbers", () => {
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
    expect([
      row?.id,
      ...(row?.previousVersions ?? []).map(v => v.id),
    ]).not.toContain('v2');
  });
});

describe('OMS-REG-PRCM-07.7 removing a version renumbers the versions after it', () => {
  it('numbers the version after a removed one by its new place', () => {
    const before = documentRows([THREE_VERSIONS], { canRemove: true });
    expect(before[0]?.version).toBe(3);
    // v2 removed: v3 moves up to 2, v1 keeps 1.
    const [after] = documentRows(
      [
        {
          ...TERMS,
          versions: THREE_VERSIONS.versions.filter(v => v.id !== 'v2'),
        },
      ],
      { canRemove: true }
    );
    expect([after?.id, after?.version]).toEqual(['v3', 2]);
    expect(after?.previousVersions?.map(v => [v.id, v.version])).toEqual([
      ['v1', 1],
    ]);
  });
});

describe("OMS-REG-PRCM-07.6 removing a document's latest version makes the highest remaining version the latest", () => {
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
});

describe("OMS-REG-PRCM-07.8 removing a document's only version removes the document", () => {
  it('shows no row for a document with no versions left', () => {
    expect(
      documentRows([{ ...TERMS, versions: [] }], { canRemove: true })
    ).toEqual([]);
  });
});

describe('documents in one panel', () => {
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

describe('OMS-REG-PRCM-07.16 downloading a document without the "view tenders" ability is rejected', () => {
  it("downloads every version through the server's tender-document file route, which checks the ability", () => {
    const [row] = documentRows([THREE_VERSIONS], { canRemove: false });
    for (const url of [
      row?.url,
      ...(row?.previousVersions ?? []).map(v => v.url),
    ])
      expect(url).toMatch(/^\/sync_files\/tender_document\/doc-terms\/v\d$/);
  });
});

describe('OMS-REG-PRCM-PLN-03.17 / .18 what an empty documents card says', () => {
  it('.17 says nothing while it has an upload area: it ends there', () => {
    expect(panelEmptyText(undefined, true)).toBeNull();
  });

  it('.18 falls back to the panel default once it has no upload area', () => {
    expect(panelEmptyText(undefined, false)).toBeUndefined();
  });

  it("keeps the caller's own line either way", () => {
    expect(panelEmptyText('No quote documents', true)).toBe(
      'No quote documents'
    );
    expect(panelEmptyText('No quote documents', false)).toBe(
      'No quote documents'
    );
  });
});
