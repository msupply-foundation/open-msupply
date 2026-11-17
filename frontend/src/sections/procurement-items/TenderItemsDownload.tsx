import { createResource, Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { saveBlob } from '@/platform/openDocument';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Text } from '@/ui/elements/typography/Text';
import { DownloadIcon } from '@/ui/icons';
import { Stack } from '@/ui/layout/Stack/Stack';
import { itemsDownloadDisabled, type TenderLine } from './itemsList';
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
 * under the button says.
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
  const lines = (): TenderLine[] => gated(data) ?? [];
  const unread = () => gated(data) === null;

  const download = () => {
    const csv = itemsToCsv(lines());
    if (csv === null) return;
    void saveBlob(
      new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
      `${t('filename.tender-items')}.csv`
    );
  };

  return (
    <Stack gap="sm">
      <Text variant="bodySmall">{t('tender.items.download-list-hint')}</Text>
      <div>
        <Button
          variant="secondary"
          icon={<DownloadIcon />}
          data-testid="tender-items-download"
          loading={data.loading}
          disabled={itemsDownloadDisabled(lines())}
          onClick={download}
        >
          {t('tender.items.download-list')}
        </Button>
      </div>
      <Show when={unread()}>
        <Alert severity="error" compact testId="tender-items-download-error">
          {t('tender.items.download-list-unread')}
        </Alert>
      </Show>
    </Stack>
  );
};
