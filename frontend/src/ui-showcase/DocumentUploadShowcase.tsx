import { createSignal, createUniqueId } from 'solid-js';
import { ContentContainer } from '../ui/layout/ContentContainer/ContentContainer';
import { Stack } from '../ui/layout/Stack/Stack';
import { DashboardCard } from '../ui/elements/dashboard/DashboardCard';
import {
  DocumentUploadPanel,
  type DocumentFile,
} from '../ui/elements/display/DocumentUploadPanel';
import { Lead, SectionTOC } from './common';
import type { PageMetadata } from './metadata';
import styles from './DocumentUploadShowcase.module.css';

// The mockup's sample documents (filename, uploaded date, size).
const INITIAL_DOCUMENTS: DocumentFile[] = [
  {
    id: 'doc-1',
    fileName: 'Delivery-note-GN-2026-0412.pdf',
    createdDatetime: '2026-06-24',
    totalBytes: Math.round(1.2 * 1024 * 1024),
    url: '#',
  },
  {
    id: 'doc-2',
    fileName: 'Waybill-scan-photo.jpg',
    createdDatetime: '2026-06-24',
    totalBytes: Math.round(3.4 * 1024 * 1024),
    url: '#',
  },
  {
    id: 'doc-3',
    fileName: 'Supplier-invoice-April.xlsx',
    createdDatetime: '2026-06-18',
    totalBytes: 480 * 1024,
    url: '#',
  },
];

/*
 * Storybook of the DocumentUploadPanel — the generic "Documents" surface used
 * by record detail views (inbound shipments, requisitions, purchase orders):
 * a drag & drop upload zone above a plain file list with per-row delete. Fully
 * interactive here (uploads append, deletes remove) against local state; a real
 * detail view wires the same callbacks to the sync_files endpoint.
 */
export const documentUploadMetadata: PageMetadata = {
  id: 'document-upload',
  title: 'Document upload',
  searchTerms: ['file', 'attachment', 'upload'],
  items: [
    {
      id: 'document-upload-full',
      title: 'Upload zone',
      searchTerms: ['dropzone', 'attach', 'documents tab'],
    },
    {
      id: 'document-upload-readonly',
      title: 'Read-only',
      searchTerms: ['view', 'locked', 'no delete'],
    },
    {
      id: 'document-upload-empty',
      title: 'Empty state',
      searchTerms: ['none', 'placeholder'],
    },
    {
      id: 'document-upload-versioned',
      title: 'Versioned',
      searchTerms: ['version', 'uploaded by', 'history'],
    },
    {
      id: 'document-upload-captioned',
      title: 'Versioned with captions',
      searchTerms: ['caption', 'quote template', 'loaded from'],
    },
  ],
};

// A versioned list (the purchase order Documents tab): one row per file name,
// the latest upload with its earlier versions beneath it, each its own upload.
const VERSIONED_DOCUMENTS: DocumentFile[] = [
  {
    id: 'po-3',
    fileName: 'Official-purchase-order.pdf',
    uploadedBy: 'carol',
    createdDatetime: '2026-06-24',
    version: 3,
    totalBytes: 620 * 1024,
    url: '#',
    previousVersions: [
      {
        id: 'po-2',
        fileName: 'Official-purchase-order.pdf',
        uploadedBy: 'bob',
        createdDatetime: '2026-06-17',
        version: 2,
        totalBytes: 610 * 1024,
        url: '#',
      },
      {
        id: 'po-1',
        fileName: 'Official-purchase-order.pdf',
        uploadedBy: 'alice',
        createdDatetime: '2026-06-10',
        version: 1,
        totalBytes: 590 * 1024,
        url: '#',
      },
    ],
  },
  {
    id: 'quote-1',
    fileName: 'Supplier-quote.xlsx',
    uploadedBy: 'carol',
    createdDatetime: '2026-06-12',
    version: 1,
    totalBytes: 88 * 1024,
    url: '#',
  },
];

// A versioned list whose versions carry the caller's caption in place of the
// upload date (a supplier's returned quote templates, each version the file
// its quotes were loaded from).
const CAPTIONED_DOCUMENTS: DocumentFile[] = [
  {
    id: 'template-2',
    fileName: 'T-104-SUP01 quote template.xlsx',
    uploadedBy: 'carol',
    createdDatetime: '2026-09-24T10:42:00',
    caption: 'Quotes loaded from this file 24/09/2026 10:42',
    version: 2,
    totalBytes: 54 * 1024,
    url: '#',
    canDelete: false,
    previousVersions: [
      {
        id: 'template-1',
        fileName: 'T-104-SUP01 quote template.xlsx',
        uploadedBy: 'bob',
        createdDatetime: '2026-09-17T15:05:00',
        caption: 'Quotes loaded from this file 17/09/2026 15:05',
        version: 1,
        totalBytes: 52 * 1024,
        url: '#',
        canDelete: false,
      },
    ],
  },
];

export const DocumentUploadShowcase = () => {
  const [documents, setDocuments] = createSignal<DocumentFile[]>([
    ...INITIAL_DOCUMENTS,
  ]);

  const onUpload = (files: File[]) =>
    setDocuments(prev => [
      ...files.map(file => ({
        id: createUniqueId(),
        fileName: file.name,
        createdDatetime: new Date().toISOString(),
        totalBytes: file.size,
        url: '#',
      })),
      ...prev,
    ]);

  const onDelete = (document: DocumentFile) =>
    setDocuments(prev => prev.filter(doc => doc.id !== document.id));

  return (
    <ContentContainer size="form" align="start">
      <Stack gap="lg">
        <SectionTOC page={documentUploadMetadata} />
        <DashboardCard
          id="document-upload-full"
          title="Document upload — the whole Documents tab"
        >
          <Lead>
            A drag & drop upload zone above a plain file list — file-type icon,
            name link, date uploaded, size, per-row delete. Not a table: a
            semantic <code>&lt;ul&gt;</code> on a shared grid. The caller owns
            the upload/delete transport (<code>onUpload</code> /{' '}
            <code>onDelete</code>); opening the panel owns — the name link
            routes through the <code>openDocument</code> platform capability
            (kdd/capacitor-plugins): a browser tab on web, the OS viewer under
            the Android shell. The line under the zone names what it takes, read
            from <code>accept</code> and <code>maxSize</code>. Try dropping a
            file, or delete a row.
          </Lead>
          <div class={styles.frame}>
            <DocumentUploadPanel
              documents={documents()}
              onUpload={onUpload}
              onDelete={onDelete}
              accept=".pdf,.docx,.xlsx,.csv,.png,.jpg,.jpeg"
              maxSize={50 * 1024 * 1024}
            />
          </div>
        </DashboardCard>

        <DashboardCard
          id="document-upload-readonly"
          title="Read-only — no upload zone, no delete"
        >
          <Lead>
            Omit <code>onUpload</code> (or set <code>canUpload=false</code>) to
            hide the zone, and <code>onDelete</code> to drop the delete action —
            e.g. a finalised record.
          </Lead>
          <div class={styles.frame}>
            <DocumentUploadPanel documents={INITIAL_DOCUMENTS} />
          </div>
        </DashboardCard>

        <DashboardCard id="document-upload-empty" title="Empty state">
          <Lead>
            No documents yet — the zone invites the first upload. With no{' '}
            <code>accept</code> there is nothing to name, so no line under it.
          </Lead>
          <div class={styles.frame}>
            <DocumentUploadPanel documents={[]} onUpload={() => {}} />
          </div>
        </DashboardCard>

        <DashboardCard
          id="document-upload-versioned"
          title="Versioned — one row per document, earlier versions beneath"
        >
          <Lead>
            <code>versioned</code> adds Uploaded by and Version beside the
            upload date, each row reading its own upload. The caller groups
            same-named uploads (a record's documents module knows what makes two
            uploads one document — <code>groupDocumentVersions</code> in{' '}
            <code>domain/syncFiles</code>); the panel presents the latest and
            unfolds the rest from the chevron beside the version number. Each
            earlier version opens and removes on its own. The number is a
            version's place in the document's upload order.
          </Lead>
          <div class={styles.frame}>
            <DocumentUploadPanel
              documents={VERSIONED_DOCUMENTS}
              versioned
              onDelete={() => {}}
            />
          </div>
        </DashboardCard>

        <DashboardCard
          id="document-upload-captioned"
          title="Versioned with captions — the caller's words for each version"
        >
          <Lead>
            A version may carry a <code>caption</code>, read in place of its
            upload date in the Uploaded column: here a supplier's returned quote
            templates, where each version is the file its quotes were loaded
            from. The Uploaded track widens to hold the caption, and the list
            stacks a little sooner as a result. A version without one shows its
            date as before.
          </Lead>
          <div class={styles.frame}>
            <DocumentUploadPanel
              documents={CAPTIONED_DOCUMENTS}
              versioned
              listHeading="Returned quote templates"
            />
          </div>
        </DashboardCard>
      </Stack>
    </ContentContainer>
  );
};
