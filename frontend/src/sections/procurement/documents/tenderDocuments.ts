import { postFiles } from '@/api/postFiles';
import { localisedDateTime } from '@/intl';
import { syncFileUrl } from '@/domain/syncFiles';
import type { DocumentFile } from '@/ui/elements/display/DocumentUploadPanel';
import type {
  TenderDocumentVersionFragment,
  TenderDocumentsResult,
} from '../tender.generated';
import type { TenderOwnedDocumentsVariables } from './tenderOwnedDocuments.generated';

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
 * The variables of an owner's documents read: the server returns only that
 * invited supplier's or that quote's documents of the purpose, never every
 * owner's of the tender.
 */
export const ownedDocumentsVariables = (
  storeId: string,
  tenderId: string,
  purpose: TenderDocumentPurpose,
  owner: TenderDocumentOwner
): TenderOwnedDocumentsVariables => ({
  storeId,
  id: tenderId,
  purpose,
  ...(owner.kind === 'supplier'
    ? { tenderSupplierId: owner.tenderSupplierId }
    : { tenderQuoteId: owner.tenderQuoteId }),
});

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
  document: { id: string; isFromHsh?: boolean },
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
  // The upload's date and time, so versions uploaded on the same day can be
  // told apart (rules § documents, OMS-REG-PRCM-07.4).
  caption: localisedDateTime(version.createdDatetime),
  url: tenderDocumentUrl(document.id, version.id),
  // The file Health Supply Hub sent, the document's first version, is kept
  // (hsh rules § what HSH locks); a version added after it can go.
  canDelete: options.canRemove && !(document.isFromHsh && number === 1),
});

/**
 * One row per document: its newest version, with the earlier ones as
 * `previousVersions` (newest first), each numbered by its place in the
 * server's oldest-first list. A document with no versions has no row.
 */
export const documentRows = (
  documents: readonly {
    id: string;
    isFromHsh?: boolean;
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

/**
 * What an empty panel says, as DocumentUploadPanel's `emptyText`: the
 * caller's own line when it gives one; otherwise nothing while the upload
 * area is there, since the panel then ends at it (spec/procurement/plan
 * OMS-REG-PRCM-PLN-03.17), and the panel's default "No documents have been
 * uploaded" (`undefined`) once it isn't, so a locked or read-only panel never
 * ends in nothing (.18).
 */
export const panelEmptyText = (
  emptyText: string | undefined,
  canUpload: boolean
): string | null | undefined => emptyText ?? (canUpload ? null : undefined);
