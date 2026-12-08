import { createResource, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { saveBlob } from '@/platform/openDocument';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ErrorDetails } from '@/ui/elements/feedback/ErrorDetails';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  createFileDownload,
  downloadIcon,
  downloadLabel,
} from '@/domain/reportFiles/fileDownload';
import { itemsDownload, type TenderLine } from './itemsList';
import { itemsToCsv } from './itemsToCsv';
import { TenderLines } from './tenderItems.generated';

export interface TenderItemsDownloadProps {
  storeId: string;
  tenderId: string;
}

/**
 * The tender's items list, from the page's Export/Print (spec/procurement/items
 * ui-surface I1 › exporting; rules § exporting the list): the lines in the
 * import template's columns, to edit and import into another tender. Mounted
 * with the Export/Print dialog, so the lines are read as it opens; disabled
 * while the tender has none, or while they couldn't be read, which a line
 * under the button says. The button says whether the file was saved
 * (domain/reportFiles/fileDownload).
 */
export const TenderItemsDownload: Component<
  TenderItemsDownloadProps
> = props => {
  // Read without suspending: the dialog is already open. `null` is a read
  // that failed, told apart from a tender with no lines.
  const [data] = createResource(
    () => ({ storeId: props.storeId, tenderId: props.tenderId }),
    async (variables): Promise<TenderLine[] | null> => {
      const result = await graphqlFetch(TenderLines, variables);
      return result.kind === 'success' ? result.data.tenderLines.nodes : null;
    }
  );
  const state = () => itemsDownload(gated(data));

  const file = createFileDownload();
  const download = () => {
    const csv = itemsToCsv(state().lines);
    if (csv === null) return;
    void file.run(() =>
      saveBlob(
        new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
        `${t('filename.tender-items')}.csv`
      )
    );
  };

  return (
    <Stack gap="sm">
      <Text variant="bodySmall">{t('tender.items.download-list-hint')}</Text>
      <div>
        <Button
          variant="secondary"
          icon={downloadIcon(file.outcome())}
          aria-live="polite"
          data-testid="tender-items-download"
          loading={data.loading || file.busy()}
          disabled={state().disabled}
          onClick={download}
        >
          {downloadLabel(file.outcome(), t('tender.items.download-list'))}
        </Button>
      </div>
      <Show when={file.failure()}>
        {message => (
          <Alert severity="error" compact testId="tender-items-download-failed">
            {t('messages.cannot-save-file')}
            <ErrorDetails detail={message()} />
          </Alert>
        )}
      </Show>
      <Show when={state().unread}>
        <Alert severity="error" compact testId="tender-items-download-error">
          {t('tender.items.download-list-unread')}
        </Alert>
      </Show>
    </Stack>
  );
};
