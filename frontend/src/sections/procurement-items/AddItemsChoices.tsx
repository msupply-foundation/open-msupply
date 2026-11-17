import {
  createSignal,
  onCleanup,
  onMount,
  Show,
  type Component,
} from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { Text } from '@/ui/elements/typography/Text';
import { DownloadIcon } from '@/ui/icons';
import { CardGrid } from '@/ui/layout/CardGrid/CardGrid';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { Stack } from '@/ui/layout/Stack/Stack';
import { carriesFiles } from './itemsList';
import styles from './AddItemsChoices.module.css';

export interface AddItemsChoicesProps {
  /** The toolbar's Add items, which the drawn arrow points to. */
  addItems: () => HTMLElement | undefined;
  /** Downloads the blank import template. */
  downloadTemplate: () => void;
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
  // the page's inline end, so it follows the button however the toolbar is
  // laid out.
  const [tipFromEnd, setTipFromEnd] = createSignal<number>();
  const place = () => {
    const button = props.addItems();
    if (!root || !button) return setTipFromEnd(undefined);
    const page = root.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    const middle = box.left + box.width / 2;
    setTipFromEnd(
      getComputedStyle(root).direction === 'rtl'
        ? middle - page.left
        : page.right - middle
    );
  };
  onMount(() => {
    place();
    const observer = new ResizeObserver(place);
    if (root) observer.observe(root);
    const button = props.addItems();
    if (button) observer.observe(button);
    onCleanup(() => observer.disconnect());
  });

  // While a file is dragged over the page, the page says it will take it.
  const [fileOver, setFileOver] = createSignal(false);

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
      onDragOver={event => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault();
        setFileOver(true);
      }}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setFileOver(false);
      }}
      onDrop={event => {
        if (!carriesFiles(event.dataTransfer)) return;
        event.preventDefault();
        setFileOver(false);
        const file = event.dataTransfer?.files[0];
        if (file) props.onFileDropped(file);
      }}
    >
      {/* Drawn, so hidden from screen readers: the line under the heading
          says the same in words. A long curve where the page is wide, a
          short one where it isn't, none on a phone. */}
      <Show when={tipFromEnd() !== undefined}>
        <svg
          class={`${styles.arrow} ${styles.arrowLong}`}
          viewBox="0 0 160 120"
          aria-hidden="true"
          data-testid="tender-items-add-arrow-long"
        >
          <path class={styles.arrowLine} d="M8 112 C 60 108, 129 82, 141 8" />
          <path class={styles.arrowHead} d="M132.3 17.7 L141 8 L145.9 20" />
        </svg>
        <svg
          class={`${styles.arrow} ${styles.arrowShort}`}
          viewBox="0 0 48 64"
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
                  icon={<DownloadIcon />}
                  data-testid="tender-items-choice-template"
                  onClick={() => props.downloadTemplate()}
                >
                  {t('tender.items.download-the-template')}
                </Button>
              </div>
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
