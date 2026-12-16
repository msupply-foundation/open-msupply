import { For, Show, type JSX } from 'solid-js';
import { t } from '../../../intl';
import { AlertTriangleIcon } from '../../icons';
import { Dialog } from '../feedback/Dialog';
import { OkButton } from '../buttons/StandardButtons';
import { Text } from '../typography/Text';
import type { FileLike, FileRejection } from '../inputs/uploadFiles';
import { acceptedFilesText, refusalReason } from './documentUploadRefusals';
import styles from './RefusedFilesDialog.module.css';

export interface RefusedFilesDialogProps {
  /** The files the last pick or drop refused. */
  refused: readonly FileRejection<FileLike>[];
  /** The zone's own accept list and per-file limit: what it says it takes. */
  accept?: string;
  maxSize?: number;
  onClose: () => void;
}

/*
 * What an upload zone says when it refuses a file (ui-standards › controls §
 * action feedback): an acknowledgement dialog titled for one file or several,
 * one line per refused file with its reason, then what the zone does take,
 * read from the same `accept`/`maxSize` it filters with, and a single OK.
 *
 * Mount it only while there is something to report: its ids must be unique in
 * the document (e2e/TESTIDS.md). A zone that already sits in a dialog opens it
 * on top, as a ConfirmDialog opens over a line editor; OK closes it alone and
 * returns focus to the zone, the dialog beneath untouched.
 */
export const RefusedFilesDialog = (
  props: RefusedFilesDialogProps
): JSX.Element => {
  const accepts = () =>
    acceptedFilesText({ accept: props.accept, maxSize: props.maxSize });
  return (
    <Dialog
      open
      onClose={() => props.onClose()}
      testId="document-upload-refused-modal"
      icon={
        <span class={styles.refusedIcon}>
          <AlertTriangleIcon />
        </span>
      }
      title={
        props.refused.length === 1
          ? t('heading.file-cant-be-uploaded')
          : t('heading.files-cant-be-uploaded')
      }
      actions={
        <OkButton
          data-testid="dialog-button-ok"
          onClick={() => props.onClose()}
        />
      }
    >
      <Text as="ul" class={styles.refusedFiles}>
        <For each={props.refused}>
          {rejection => (
            <Text as="li" data-testid="document-upload-refused-file">
              {refusalReason(rejection, props.maxSize)}
            </Text>
          )}
        </For>
      </Text>
      <Show when={accepts()}>
        {text => <Text data-testid="document-upload-accepts">{text()}</Text>}
      </Show>
    </Dialog>
  );
};

/**
 * What an upload zone takes, as a hidden element for its Browse button's
 * `describedBy`: a screen reader hears, before a pick, the sentence the
 * refused-files dialog ends with. Hidden rather than visually hidden, so a
 * screen reader reading the page doesn't meet it a second time; a description
 * reference still reads it. Nothing when there is nothing to say: then
 * `acceptedFilesText` is undefined, and so should the zone's `describedBy` be.
 */
export const AcceptedFilesDescription = (props: {
  id: string;
  accept?: string;
  maxSize?: number;
}): JSX.Element => (
  <Show
    when={acceptedFilesText({ accept: props.accept, maxSize: props.maxSize })}
  >
    {text => (
      <Text id={props.id} hidden>
        {text()}
      </Text>
    )}
  </Show>
);
