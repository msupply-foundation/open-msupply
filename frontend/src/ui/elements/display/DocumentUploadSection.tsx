import { createSignal, createUniqueId, For, Show, type JSX } from 'solid-js';
import { t } from '../../../intl';
import { AlertTriangleIcon } from '../../icons';
import { Dialog } from '../feedback/Dialog';
import { OkButton } from '../buttons/StandardButtons';
import { Text } from '../typography/Text';
import { UploadZone } from '../inputs/UploadZone';
import type { FileRejection } from '../inputs/uploadFiles';
import { acceptedFilesText, refusalReason } from './documentUploadRefusals';
import styles from './DocumentUploadPanel.module.css';

export interface DocumentUploadSectionProps {
  onUpload: (files: File[]) => void;
  onRejected?: (rejections: FileRejection<File>[]) => void;
  accept?: string;
  maxSize?: number;
  /** Leave out the "Upload documents" heading (the panel's
   * `headingsHidden`). */
  headingHidden?: boolean;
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
 * `onUpload` as usual; the caller hears of the refused ones through
 * `onRejected`, after the dialog has opened, and has nothing left to show.
 *
 * Its own file, apart from DocumentUploadPanel, so the refusal can be tested
 * without a DOM: what the tests read renders through components alone (the
 * text through `Text`), never a bare element.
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

  return (
    <>
      <Show when={!props.headingHidden}>
        <Text variant="heading" level={3} class={styles.heading}>
          {t('heading.upload-documents')}
        </Text>
      </Show>
      <UploadZone
        onFiles={files => props.onUpload(files)}
        onRejected={rejections => {
          setRefused(rejections);
          props.onRejected?.(rejections);
        }}
        accept={props.accept}
        maxSize={props.maxSize}
        multiple
        inputTestId="document-upload-input"
        describedBy={accepts() ? acceptsId : undefined}
      />
      {/* Hidden, yet still read as the Browse button's description: a
          description reference reads a hidden element's text. Hidden, rather
          than visually hidden, so a screen reader reading the page doesn't
          meet it a second time. */}
      <Show when={accepts()}>
        {text => (
          <Text id={acceptsId} hidden>
            {text()}
          </Text>
        )}
      </Show>
      {/* An acknowledgement, so one OK and no Cancel (ui-standards › controls
          § dialogs). Mounted only while open: its ids must be unique in the
          document (e2e/TESTIDS.md). */}
      <Show when={refused()}>
        {files => (
          <Dialog
            open
            onClose={close}
            testId="document-upload-refused-modal"
            icon={
              <span class={styles.refusedIcon}>
                <AlertTriangleIcon />
              </span>
            }
            title={
              files().length === 1
                ? t('heading.file-cant-be-uploaded')
                : t('heading.files-cant-be-uploaded')
            }
            actions={
              <OkButton data-testid="dialog-button-ok" onClick={close} />
            }
          >
            <Text as="ul" class={styles.refusedFiles}>
              <For each={files()}>
                {rejection => (
                  <Text as="li" data-testid="document-upload-refused-file">
                    {refusalReason(rejection, props.maxSize)}
                  </Text>
                )}
              </For>
            </Text>
            <Show when={accepts()}>
              {text => (
                <Text data-testid="document-upload-accepts">{text()}</Text>
              )}
            </Show>
          </Dialog>
        )}
      </Show>
    </>
  );
};
