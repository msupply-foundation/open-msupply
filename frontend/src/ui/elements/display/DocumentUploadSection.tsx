import { createSignal, createUniqueId, Show, type JSX } from 'solid-js';
import { t } from '../../../intl';
import { Text } from '../typography/Text';
import { UploadZone } from '../inputs/UploadZone';
import type { FileRejection } from '../inputs/uploadFiles';
import { acceptedFilesText } from './documentUploadRefusals';
import {
  AcceptedFilesDescription,
  RefusedFilesDialog,
} from './RefusedFilesDialog';
import styles from './DocumentUploadPanel.module.css';

export interface DocumentUploadSectionProps {
  onUpload: (files: File[]) => void;
  accept?: string;
  maxSize?: number;
  /** Leave out the "Upload documents" heading (the panel's
   * `headingsHidden`). */
  headingHidden?: boolean;
  /**
   * Why nothing can be uploaded — for a permission, the one the user lacks
   * (the panel's `disabledReason`). Set, the zone is disabled and the reason
   * describes its Browse button, from a hidden element, for a screen reader.
   * Nothing extra shows on screen: a record the user can't change says why
   * once, in the read-only notice at the top of its page
   * (ui-standards/validation § permission gating).
   */
  disabledReason?: string;
}

/*
 * The documents panel's upload half: its heading (unless hidden), the upload
 * zone, and the dialog that reports a file the zone refused (not an accepted
 * type, or over `maxSize`). The dialog names each refused file with its
 * reason, then what the zone does take, read from the same `accept`/`maxSize`
 * it filters with.
 * The zone itself shows neither, so the dialog is where a sighted user learns
 * them — at the moment they matter. A screen-reader user hears the same
 * sentence before picking: it describes the zone's Browse button
 * (aria-describedby) from a hidden element, so nothing extra shows on screen
 * and the two can't drift. Accepted files from the same pick or drop go to
 * `onUpload` as usual; the refused ones are the dialog's alone, so the caller
 * has nothing to report.
 *
 * Its own file, apart from DocumentUploadPanel, so its tests render the
 * upload half alone, with the real zone.
 */
export const DocumentUploadSection = (
  props: DocumentUploadSectionProps
): JSX.Element => {
  // The files the last pick or drop refused, while their dialog is open.
  const [refused, setRefused] = createSignal<FileRejection<File>[]>();
  const close = () => setRefused(undefined);
  // What the zone takes: absent when there is neither a type list it can
  // name nor a cap.
  const accepts = () =>
    acceptedFilesText({ accept: props.accept, maxSize: props.maxSize });
  const acceptsId = createUniqueId();
  const reasonId = createUniqueId();
  const describedBy = () =>
    [
      props.disabledReason ? reasonId : undefined,
      accepts() ? acceptsId : undefined,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <>
      <Show when={!props.headingHidden}>
        <Text variant="heading" level={3} class={styles.heading}>
          {t('heading.upload-documents')}
        </Text>
      </Show>
      <UploadZone
        onFiles={files => props.onUpload(files)}
        onRejected={rejections => setRefused(rejections)}
        accept={props.accept}
        maxSize={props.maxSize}
        multiple
        inputTestId="document-upload-input"
        testId="document-upload-zone"
        disabled={!!props.disabledReason}
        describedBy={describedBy()}
      />
      <Show when={props.disabledReason}>
        {reason => (
          <span id={reasonId} hidden>
            {reason()}
          </span>
        )}
      </Show>
      <AcceptedFilesDescription
        id={acceptsId}
        accept={props.accept}
        maxSize={props.maxSize}
      />
      <Show when={refused()}>
        {files => (
          <RefusedFilesDialog
            refused={files()}
            accept={props.accept}
            maxSize={props.maxSize}
            onClose={close}
          />
        )}
      </Show>
    </>
  );
};
