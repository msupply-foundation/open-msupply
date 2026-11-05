import { createResource, createSignal, Show, type Component } from 'solid-js';
import { formatFileSize, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import {
  ACCEPT,
  batchTooLarge,
  describeRejections,
  MAX_BATCH_BYTES,
  MAX_FILE_BYTES,
} from '@/domain/syncFiles/documentUploads';
import { DocumentUploadPanel } from '@/ui/elements/display/DocumentUploadPanel';
import { Alert } from '@/ui/elements/feedback/Alert';
import type { FileRejection } from '@/ui/elements/inputs/uploadFiles';
import {
  RemoveTenderDocumentVersion,
  TenderDocuments,
} from '../tender.generated';
import {
  documentRows,
  uploadTenderDocuments,
  type TenderDocumentPurpose,
} from './tenderDocuments';

export interface TenderDocumentsPanelProps {
  storeId: string;
  tenderId: string;
  purpose: TenderDocumentPurpose;
  /** The upload area is shown (the stage's field state, and the ability). */
  canUpload: boolean;
  /** Each version's remove action is shown (same terms as the upload area). */
  canRemove: boolean;
  /** The list heading, already translated. */
  heading?: string;
  /** Shown when the tender has no documents for this purpose. */
  emptyText?: string;
  /** Called after an upload or a removal has landed and the list re-read. */
  onChanged?: () => void;
}

/**
 * The shared record-documents panel in its versioned mode, for one tender and
 * one purpose (spec/procurement ui-surface S4). It reads the documents itself
 * (oldest version first from the server; the newest is the row, the earlier
 * ones unfold beneath it), uploads through the tender document route, and
 * removes a version through `removeTenderDocumentVersion`.
 */
export const TenderDocumentsPanel: Component<
  TenderDocumentsPanelProps
> = props => {
  const [errorMessage, setErrorMessage] = createSignal<string>();

  const [documents, { refetch }] = createResource(
    () => ({
      storeId: props.storeId,
      id: props.tenderId,
      purpose: props.purpose,
    }),
    async variables => {
      const result = await graphqlFetch(TenderDocuments, variables);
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
      setErrorMessage(
        t('error.upload-too-large', {
          maxSize: formatFileSize(MAX_BATCH_BYTES),
        })
      );
      return;
    }
    const result = await uploadTenderDocuments(
      props.storeId,
      props.tenderId,
      props.purpose,
      files
    );
    if (result.ok) await changed();
    else showFailure(result.message);
  };

  const onRemove = async (version: { id: string }) => {
    setErrorMessage(undefined);
    const result = await graphqlFetch(RemoveTenderDocumentVersion, {
      storeId: props.storeId,
      input: { id: version.id },
    });
    if (result.kind !== 'success') return;
    const response = result.data.removeTenderDocumentVersion;
    if (response.__typename === 'RemoveTenderDocumentVersionError')
      showFailure(response.error.description);
    else await changed();
  };

  const onRejected = (rejections: FileRejection<File>[]) =>
    setErrorMessage(describeRejections(rejections));

  return (
    <>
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
        emptyText={props.emptyText}
        accept={ACCEPT}
        maxSize={MAX_FILE_BYTES}
        canUpload={props.canUpload}
        onUpload={files => void onUpload(files)}
        onDelete={version => void onRemove(version)}
        onRejected={onRejected}
      />
    </>
  );
};
