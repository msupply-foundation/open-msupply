import { postFiles } from '@/api/postFiles';
import { syncFileUrl } from '@/domain/syncFiles';
import type { DocumentFile } from '@/ui/elements/display/DocumentUploadPanel';
import type {
  TenderDocumentVersionFragment,
  TenderDocumentsResult,
} from '../tender.generated';

// The tender document panel's logic (spec/procurement ui-surface S4, rules §
// documents). The server lists a document's versions oldest first, and a
// version's number is its place in that list.

export type TenderDocumentPurpose =
  'INTERNAL' | 'FOR_SUPPLIERS' | 'APPROVAL' | 'FROM_SUPPLIER' | 'ITEM_SPECIFIC';

/**
 * Whose documents a panel holds, for a purpose that belongs to a part of the
 * tender rather than the tender itself (spec/procurement/sourcing rules §
 * documents on the Source tab): an invited supplier's own documents
 * (FROM_SUPPLIER), or a quote's photos and attachments (ITEM_SPECIFIC). The
 * tender's own purposes have no owner.
 */
export type TenderDocumentOwner =
  | { kind: 'supplier'; tenderSupplierId: string }
  | { kind: 'quote'; tenderQuoteId: string };

const ownerId = (owner: TenderDocumentOwner): string =>
  owner.kind === 'supplier' ? owner.tenderSupplierId : owner.tenderQuoteId;

type Node = Extract<
  TenderDocumentsResult['tender'],
  { __typename: 'TenderNode' }
>;
export type TenderDocument = Node['documents'][number];
type Version = TenderDocumentVersionFragment;

/** The sync-file table tender documents are stored under. */
export const TENDER_DOCUMENT_TABLE = 'tender_document';

/** A version's download URL, `/sync_files/tender_document/{doc}/{file}`. */
export const tenderDocumentUrl = (
  documentId: string,
  versionId: string
): string => syncFileUrl(TENDER_DOCUMENT_TABLE, documentId, versionId);

/**
 * The upload route: `/tender_documents/{store}/{tender}/{purpose}`, with
 * `?ownerId=` naming the invited supplier or quote the documents belong to.
 */
export const tenderDocumentUploadUrl = (
  storeId: string,
  tenderId: string,
  purpose: TenderDocumentPurpose,
  owner?: TenderDocumentOwner
): string => {
  const path = `/tender_documents/${storeId}/${tenderId}/${purpose}`;
  return owner
    ? `${path}?${new URLSearchParams({ ownerId: ownerId(owner) }).toString()}`
    : path;
};

/**
 * The documents a panel lists: the tender's documents for its purpose, kept
 * to the owner's when it has one. The server lists a purpose's documents for
 * every supplier or quote of the tender, each naming its owner.
 */
export const ownedDocuments = <
  T extends { tenderSupplierId?: string | null; tenderQuoteId?: string | null },
>(
  documents: readonly T[],
  owner: TenderDocumentOwner | undefined
): T[] =>
  owner
    ? documents.filter(document =>
        owner.kind === 'supplier'
          ? document.tenderSupplierId === owner.tenderSupplierId
          : document.tenderQuoteId === owner.tenderQuoteId
      )
    : [...documents];

export type UploadResult = { ok: boolean; message?: string };

/** Uploads files as versions of the tender's documents for one purpose, or
 * of its invited supplier's or quote's when an owner is given. */
export const uploadTenderDocuments = async (
  storeId: string,
  tenderId: string,
  purpose: TenderDocumentPurpose,
  files: File[],
  owner?: TenderDocumentOwner
): Promise<UploadResult> => {
  const sent = await postFiles(
    tenderDocumentUploadUrl(storeId, tenderId, purpose, owner),
    files
  );
  if (sent.kind === 'unreachable') return { ok: false, message: sent.message };
  return sent.response.ok
    ? { ok: true }
    : { ok: false, message: `HTTP ${sent.response.status}` };
};

type RowOptions = { canRemove: boolean };

const versionRow = (
  document: { id: string },
  version: Version,
  number: number,
  options: RowOptions
): DocumentFile => ({
  id: version.id,
  fileName: version.fileName,
  createdDatetime: version.createdDatetime,
  totalBytes: version.totalBytes,
  uploadedBy: version.user?.username,
  version: number,
  url: tenderDocumentUrl(document.id, version.id),
  canDelete: options.canRemove,
});

/**
 * One row per document: its newest version, with the earlier ones as
 * `previousVersions` (newest first), each numbered by its place in the
 * server's oldest-first list. A document with no versions has no row.
 */
export const documentRows = (
  documents: readonly {
    id: string;
    versions: readonly Version[];
  }[],
  options: RowOptions
): DocumentFile[] =>
  documents.flatMap(document => {
    const { versions } = document;
    const newest = versions[versions.length - 1];
    if (!newest) return [];
    return [
      {
        ...versionRow(document, newest, versions.length, options),
        previousVersions: versions
          .slice(0, -1)
          .map((version, index) =>
            versionRow(document, version, index + 1, options)
          )
          .reverse(),
      },
    ];
  });
