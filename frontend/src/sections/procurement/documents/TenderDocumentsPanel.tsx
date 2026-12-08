import { createResource, createSignal, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import {
  ACCEPT,
  batchTooLarge,
  batchTooLargeMessage,
  MAX_FILE_BYTES,
} from '@/domain/syncFiles/documentUploads';
import { DocumentUploadPanel } from '@/ui/elements/display/DocumentUploadPanel';
import { Alert } from '@/ui/elements/feedback/Alert';
import {
  RemoveTenderDocumentVersion,
  TenderDocuments,
} from '../tender.generated';
import {
  documentRows,
  ownedDocumentsVariables,
  panelEmptyText,
  uploadTenderDocuments,
  type TenderDocumentOwner,
  type TenderDocumentPurpose,
} from './tenderDocuments';
import { TenderOwnedDocuments } from './tenderOwnedDocuments.generated';
import { notCounted, type TrackSave } from '../frame/saveTracker';

export interface TenderDocumentsPanelProps {
  storeId: string;
  tenderId: string;
  purpose: TenderDocumentPurpose;
  /** The invited supplier or quote whose documents these are, for a purpose
   * that belongs to one; omitted for the tender's own. */
  owner?: TenderDocumentOwner;
  /** The upload area is shown (the stage's field state, and the ability). */
  canUpload: boolean;
  /** Each version's remove action is shown (same terms as the upload area). */
  canRemove: boolean;
  /** The list heading, already translated. */
  heading?: string;
  /** Shown when the tender (or the owner) has no documents for this
   * purpose. Unset, an empty list shows nothing while the upload area is
   * there (the panel ends at it), and "No documents have been uploaded" once
   * it isn't (`panelEmptyText`). */
  emptyText?: string;
  /** Leave out the upload and list headings, inside a card titled for its
   * documents (DocumentUploadPanel `headingsHidden`). */
  headingsHidden?: boolean;
  /** Fill the card's width (DocumentUploadPanel `fullWidth`). */
  fullWidth?: boolean;
  /** `data-testid` on the panel's wrapper (e2e/TESTIDS.md). */
  testId?: string;
  /** Called after an upload or a removal has landed and the list re-read. */
  onChanged?: () => void;
  /**
   * Counts each upload and removal for the tender header's save status, for
   * a panel straight on the page (Plan's); a window's panel isn't counted.
   */
  track?: TrackSave;
}

/**
 * The shared record-documents panel in its versioned mode, for one tender and
 * one purpose (spec/procurement ui-surface S4), or one invited supplier's or
 * quote's documents for a purpose that belongs to one (sourcing ui-surface
 * SR3, SR4). It reads the documents itself (oldest version first from the
 * server; the newest is the row, the earlier ones unfold beneath it), uploads
 * through the tender document route, and removes a version through
 * `removeTenderDocumentVersion`.
 */
export const TenderDocumentsPanel: Component<
  TenderDocumentsPanelProps
> = props => {
  const [errorMessage, setErrorMessage] = createSignal<string>();

  // Keyed by value, so a re-render handing the same owner never re-reads.
  const [documents, { refetch }] = createResource(
    () =>
      JSON.stringify({
        storeId: props.storeId,
        id: props.tenderId,
        purpose: props.purpose,
        owner: props.owner ?? null,
      }),
    async key => {
      const { owner, ...variables } = JSON.parse(key) as {
        storeId: string;
        id: string;
        purpose: TenderDocumentPurpose;
        owner: TenderDocumentOwner | null;
      };
      if (!owner) {
        const result = await graphqlFetch(TenderDocuments, variables);
        return result.kind === 'success' &&
          result.data.tender.__typename === 'TenderNode'
          ? result.data.tender.documents
          : [];
      }
      const result = await graphqlFetch(
        TenderOwnedDocuments,
        ownedDocumentsVariables(
          variables.storeId,
          variables.id,
          variables.purpose,
          owner
        )
      );
      return result.kind === 'success' &&
        result.data.tender.__typename === 'TenderNode'
        ? result.data.tender.documents
        : [];
    }
  );
  const rows = () =>
    documentRows(gated(documents) ?? [], { canRemove: props.canRemove });

  const changed = async () => {
    await refetch();
    props.onChanged?.();
  };
  const showFailure = (message?: string) =>
    setErrorMessage(t('error.an-error-occurred', { message: message ?? '' }));

  const onUpload = async (files: File[]) => {
    setErrorMessage(undefined);
    if (batchTooLarge(files)) {
      setErrorMessage(batchTooLargeMessage());
      return;
    }
    const uploading = uploadTenderDocuments(
      props.storeId,
      props.tenderId,
      props.purpose,
      files,
      props.owner
    );
    await (props.track ?? notCounted)(uploading.then(sent => sent.ok));
    const result = await uploading;
    if (result.ok) await changed();
    else showFailure(result.message);
  };

  // Resolves to whether the version was removed; a refusal shows above the
  // list.
  const sendRemove = async (version: { id: string }): Promise<boolean> => {
    const result = await graphqlFetch(RemoveTenderDocumentVersion, {
      storeId: props.storeId,
      input: { id: version.id },
    });
    if (result.kind !== 'success') return false;
    const response = result.data.removeTenderDocumentVersion;
    if (response.__typename === 'RemoveTenderDocumentVersionError') {
      showFailure(response.error.description);
      return false;
    }
    return true;
  };
  const onRemove = async (version: { id: string }) => {
    setErrorMessage(undefined);
    const removed = await (props.track ?? notCounted)(sendRemove(version));
    if (removed) await changed();
  };

  return (
    <div data-testid={props.testId}>
      <Show when={errorMessage()}>
        {message => (
          <Alert severity="error" testId="tender-document-error">
            {message()}
          </Alert>
        )}
      </Show>
      <DocumentUploadPanel
        documents={rows()}
        versioned
        listHeading={props.heading}
        emptyText={panelEmptyText(props.emptyText, props.canUpload)}
        headingsHidden={props.headingsHidden}
        fullWidth={props.fullWidth}
        accept={ACCEPT}
        maxSize={MAX_FILE_BYTES}
        canUpload={props.canUpload}
        onUpload={files => void onUpload(files)}
        onDelete={version => void onRemove(version)}
      />
    </div>
  );
};
