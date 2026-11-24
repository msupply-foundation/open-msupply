import {
  createEffect,
  createSignal,
  onCleanup,
  Show,
  type Component,
} from 'solid-js';
import { t } from '@/intl';
import type { SaveBlobResult } from '@/platform/openDocument';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ErrorDetails } from '@/ui/elements/feedback/ErrorDetails';
import { Text } from '@/ui/elements/typography/Text';
import { CardGrid } from '@/ui/layout/CardGrid/CardGrid';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  createFileDownload,
  downloadIcon,
  downloadLabel,
} from '@/domain/reportFiles/fileDownload';
import { carriesFiles } from './itemsList';
import styles from './AddItemsChoices.module.css';

export interface AddItemsChoicesProps {
  /** The toolbar's Add items, which the drawn arrow points to. */
  addItems: () => HTMLElement | undefined;
  /** Downloads the blank import template, resolving to whether it saved. */
  downloadTemplate: () => Promise<SaveBlobResult>;
  /** A file dropped anywhere on the page: opens the import review with it. */
  onFileDropped: (file: File) => void;
}

/**
 * The Items tab while a planning tender has no lines (spec/procurement/items
 * ui-surface I1 › empty page): the ways to add items, described in the Add
 * items menu's order, with no buttons of their own, since Add items in the
 * toolbar is the one place to start. A dotted arrow points up to it. A file
 * dropped anywhere on the page opens the import review with it read.
 */
export const AddItemsChoices: Component<AddItemsChoicesProps> = props => {
  let root: HTMLDivElement | undefined;

  // Where the arrow's tip goes: under the middle of Add items, measured from
  // the page's inline end. Measured again whenever the page, the button or
  // the toolbar row holding it changes size, which is when the button moves
  // in today's toolbar; and against the new button if it's mounted again.
  const [tipFromEnd, setTipFromEnd] = createSignal<number>();
  const place = (button: HTMLElement) => {
    if (!root) return;
    const page = root.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    const middle = box.left + box.width / 2;
    setTipFromEnd(
      getComputedStyle(root).direction === 'rtl'
        ? middle - page.left
        : page.right - middle
    );
  };
  createEffect(() => {
    const button = props.addItems();
    if (!root || !button) return setTipFromEnd(undefined);
    // Observing measures once straight away, so this places the arrow too.
    const observer = new ResizeObserver(() => place(button));
    observer.observe(root);
    observer.observe(button);
    if (button.parentElement) observer.observe(button.parentElement);
    onCleanup(() => observer.disconnect());
  });

  // While a file is dragged over the page, the page says it will take it.
  // Enters and leaves are counted, as UploadZone does, so moving over the
  // cards inside the page doesn't flicker the frame.
  const [fileOver, setFileOver] = createSignal(false);
  let dragDepth = 0;

  const template = createFileDownload();

  return (
    <div
      ref={root}
      class={styles.page}
      data-testid="tender-items-add-choices"
      data-file-over={fileOver() ? '' : undefined}
      style={
        tipFromEnd() === undefined
          ? undefined
          : { '--arrow-tip-end': `${tipFromEnd()}px` }
      }
      onDragEnter={event => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault();
        dragDepth += 1;
        setFileOver(true);
      }}
      onDragOver={event => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault();
        setFileOver(true);
      }}
      onDragLeave={() => {
        dragDepth -= 1;
        if (dragDepth <= 0) {
          dragDepth = 0;
          setFileOver(false);
        }
      }}
      onDrop={event => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault();
        dragDepth = 0;
        setFileOver(false);
        const file = event.dataTransfer?.files[0];
        if (file) props.onFileDropped(file);
      }}
    >
      {/* Drawn, so hidden from screen readers: the line under the heading
          says the same in words. A long curve where the page is wide, a
          short one where it isn't, none on a phone. Each drawing ends at its
          tip's x, so its inline-end edge is the tip; the long arrowhead's
          outer arm runs a little past it (overflow: visible). */}
      <Show when={tipFromEnd() !== undefined}>
        <svg
          class={`${styles.arrow} ${styles.arrowLong}`}
          viewBox="0 0 141 120"
          aria-hidden="true"
          data-testid="tender-items-add-arrow-long"
        >
          <path class={styles.arrowLine} d="M8 112 C 60 108, 129 82, 141 8" />
          <path class={styles.arrowHead} d="M132.3 17.7 L141 8 L145.9 20" />
        </svg>
        <svg
          class={`${styles.arrow} ${styles.arrowShort}`}
          viewBox="0 0 31 64"
          aria-hidden="true"
          data-testid="tender-items-add-arrow-short"
        >
          <path class={styles.arrowLine} d="M14 60 C 10 40, 19 21, 31 7" />
          <path class={styles.arrowHead} d="M21.5 10 L31 7 L29.5 16.9" />
        </svg>
      </Show>

      <Stack gap="lg" class={styles.choices}>
        <Stack gap="sm" class={styles.intro}>
          <Text variant="heading" level={2}>
            {t('tender.items.add-heading')}
          </Text>
          <Text class={styles.lead}>{t('tender.items.add-lead')}</Text>
        </Stack>
        <CardGrid minColumnWidth="15rem" equalHeight>
          <DetailCard
            surface="panel"
            title={t('tender.items.add-from-spreadsheet')}
            testId="tender-items-choice-spreadsheet"
          >
            <Stack gap="sm">
              <Text class={styles.text}>
                {t('tender.items.add-from-spreadsheet-text')}
              </Text>
              <div>
                <Button
                  variant="ghost"
                  icon={downloadIcon(template.outcome())}
                  aria-live="polite"
                  loading={template.busy()}
                  data-testid="tender-items-choice-template"
                  onClick={() => void template.run(props.downloadTemplate)}
                >
                  {downloadLabel(
                    template.outcome(),
                    t('tender.items.download-the-template')
                  )}
                </Button>
              </div>
              <Show when={template.failure()}>
                {message => (
                  <Alert
                    severity="error"
                    compact
                    testId="tender-items-choice-template-failed"
                  >
                    {t('messages.cannot-save-file')}
                    <ErrorDetails detail={message()} />
                  </Alert>
                )}
              </Show>
              <Text class={styles.text}>
                {t('tender.items.add-from-spreadsheet-drop')}
              </Text>
            </Stack>
          </DetailCard>
          <DetailCard
            surface="panel"
            title={t('tender.items.add-from-master-list')}
            testId="tender-items-choice-master-list"
          >
            <Text class={styles.text}>
              {t('tender.items.add-from-master-list-text')}
            </Text>
          </DetailCard>
          <DetailCard
            surface="panel"
            title={t('tender.items.add-one-at-a-time')}
            testId="tender-items-choice-one"
          >
            <Text class={styles.text}>
              {t('tender.items.add-one-at-a-time-text')}
            </Text>
          </DetailCard>
        </CardGrid>
      </Stack>

      <Show when={fileOver()}>
        <div
          class={styles.dropHint}
          aria-hidden="true"
          data-testid="tender-items-drop-hint"
        >
          {t('tender.items.drop-file')}
        </div>
      </Show>
    </div>
  );
};
