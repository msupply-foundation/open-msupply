import { createSignal, Show, splitProps, type JSX } from 'solid-js';
import { t } from '../../../intl';
import { UploadIcon } from '../../icons';
import { Spinner } from '../feedback/Spinner';
import {
  partitionFiles,
  type FileRejection,
  type PartitionOptions,
} from './uploadFiles';
import styles from './UploadZone.module.css';

export interface UploadZoneProps extends PartitionOptions {
  /** Called with the files that pass `accept`/`maxSize`. */
  onFiles?: (files: File[]) => void;
  /**
   * Called with files rejected by `accept`/`maxSize`, so they can be surfaced.
   */
  onRejected?: (rejections: FileRejection<File>[]) => void;
  /**
   * Called ONCE per pick or drop with both halves, accepted and rejected — for
   * a host whose decision depends on the whole batch (a single-file dialog
   * that chooses nothing from a drop of several, which `onFiles` and
   * `onRejected` alone can't tell). Called beside them, not instead.
   */
  onPick?: (accepted: File[], rejected: FileRejection<File>[]) => void;
  /**
   * Whether the picker selects several files (default true). A DROP can
   * always carry several — the attribute only shapes the picker — so a
   * single-file host decides what a multi-file drop means, through `onPick`.
   */
  multiple?: boolean;
  disabled?: boolean;
  /**
   * Working on a picked file, such as uploading it: takes no other file, and
   * shows a spinner in place of its icon and a busy Browse button, as a
   * loading `Button` does.
   */
  loading?: boolean;
  /**
   * What the zone is doing while `loading`, such as "Checking the file", for
   * work long enough that a spinner alone looks stuck. It replaces the drop
   * invitation until loading ends, and the "or" and Browse button leave with
   * it, since there is nothing to pick until then. That line is a polite live
   * region, mounted whatever the state, so a screen reader announces the
   * change; a zone without a status never changes it, so announces nothing.
   */
  status?: string;
  class?: string;
  /**
   * `data-testid` for the hidden `<input type="file">` (locale-stable test
   * hook, e2e/TESTIDS.md) — the setInputFiles target in e2e.
   */
  inputTestId?: string;
  /** `data-testid` for the drop target itself — where e2e dispatches a drop. */
  testId?: string;
  /**
   * Id of an element that says what the zone takes (a host's sentence of
   * accepted types and size limit). Set as the Browse button's
   * `aria-describedby`, since the button is the zone's one keyboard stop, so a
   * screen reader reads it before a file is picked.
   */
  describedBy?: string;
}

/*
 * UploadZone — a hand-rolled drag-and-drop file target with a Browse button
 * (own the simple: native <input type=file> + the DnD events own the a11y and
 * platform picker; no react-dropzone). The dashed panel is a mouse affordance
 * (clicking it opens the picker); the real keyboard-operable control is the
 * Browse <button>, whose click bubbles to the same handler. Files are filtered
 * through the pure `partitionFiles` (extension/MIME/size), accepted ones handed
 * to `onFiles`, rejected ones to `onRejected`, and both together to `onPick`.
 */
export const UploadZone = (props: UploadZoneProps): JSX.Element => {
  const [local] = splitProps(props, [
    'onFiles',
    'onRejected',
    'onPick',
    'multiple',
    'disabled',
    'loading',
    'status',
    'accept',
    'maxSize',
    'class',
    'inputTestId',
    'testId',
    'describedBy',
  ]);

  const [dragging, setDragging] = createSignal(false);
  // Balances dragenter/dragleave across child elements so moving over inner
  // content doesn't flicker the highlight off.
  let dragDepth = 0;
  let inputRef: HTMLInputElement | undefined;
  const inactive = () => local.disabled || local.loading;
  const showingStatus = () => !!(local.loading && local.status);

  const dispatch = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const { accepted, rejected } = partitionFiles(Array.from(fileList), {
      accept: local.accept,
      maxSize: local.maxSize,
    });
    local.onPick?.(accepted, rejected);
    if (rejected.length > 0) local.onRejected?.(rejected);
    if (accepted.length > 0) local.onFiles?.(accepted);
  };

  const openPicker = () => {
    if (!inactive()) inputRef?.click();
  };

  const onDrop: JSX.EventHandler<HTMLDivElement, DragEvent> = event => {
    event.preventDefault();
    dragDepth = 0;
    setDragging(false);
    if (inactive()) return;
    dispatch(event.dataTransfer?.files ?? null);
  };

  return (
    <div
      class={local.class ? `${styles.zone} ${local.class}` : styles.zone}
      data-testid={local.testId}
      data-dragging={dragging() ? '' : undefined}
      data-disabled={local.disabled ? '' : undefined}
      data-loading={local.loading ? '' : undefined}
      onClick={openPicker}
      onDragEnter={event => {
        event.preventDefault();
        if (inactive()) return;
        dragDepth += 1;
        setDragging(true);
      }}
      onDragOver={event => event.preventDefault()}
      onDragLeave={() => {
        dragDepth -= 1;
        if (dragDepth <= 0) {
          dragDepth = 0;
          setDragging(false);
        }
      }}
      onDrop={onDrop}
    >
      <input
        ref={inputRef}
        type="file"
        class={styles.hiddenInput}
        accept={local.accept}
        multiple={local.multiple ?? true}
        disabled={inactive()}
        tabindex={-1}
        aria-hidden="true"
        data-testid={local.inputTestId}
        onChange={event => {
          dispatch(event.currentTarget.files);
          // Reset so re-selecting the same file fires change again.
          event.currentTarget.value = '';
        }}
      />
      <Show when={local.loading} fallback={<UploadIcon class={styles.icon} />}>
        <span class={styles.busy}>
          <Spinner sizeRem={2.25} />
        </span>
      </Show>
      <p class={styles.invite} role="status" aria-live="polite">
        {showingStatus() ? local.status : t('messages.upload-invite')}
      </p>
      <Show when={!showingStatus()}>
        <p class={styles.or}>{t('messages.upload-or')}</p>
        {/* The keyboard-operable control; its click bubbles to the zone's
            onClick to open the picker (single handler). */}
        <button
          type="button"
          class={styles.browse}
          disabled={inactive()}
          aria-busy={local.loading || undefined}
          aria-describedby={local.describedBy}
        >
          {t('button.browse-files')}
        </button>
      </Show>
    </div>
  );
};
