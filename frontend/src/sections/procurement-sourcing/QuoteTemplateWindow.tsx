import { createResource, createSignal, For, Show } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { saveBlob } from '@/platform/openDocument';
import { Button } from '@/ui/elements/buttons/Button';
import { DialogCloseButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Select } from '@/ui/elements/selectors/Select';
import { Table } from '@/ui/elements/table/Table';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import type { InvitedSupplier, TenderStatus } from './invitedSuppliers';
import {
  canDownload,
  fetchQuoteTemplate,
  fetchTemplate,
  firstSupplierId,
  GENERIC_TEMPLATE,
  genericFileName,
  genericTemplateUrl,
  previewRows,
  showsDraftNote,
  showsNoItems,
  supplierOptions,
  templateColumns,
  templateFileName,
  templateSections,
  topBlock,
} from './quoteTemplate';
import { TenderQuoteTemplatePreview } from './tenderSuppliers.generated';
import styles from './QuoteTemplateWindow.module.css';

/**
 * Downloads an invited supplier's quote template and saves it under the name
 * the server gives it. Resolves to what to show when it fails, or undefined.
 */
export const downloadQuoteTemplate = async (
  storeId: string,
  supplier: InvitedSupplier,
  tenderNumber: number | undefined,
  draft: boolean
): Promise<string | undefined> => {
  const fetched = await fetchQuoteTemplate(
    storeId,
    supplier.id,
    templateFileName(tenderNumber ?? 0, supplier.supplier.code, draft)
  );
  if (fetched.kind === 'error')
    return `${t('error.something-wrong')}: ${fetched.message}`;
  const saved = await saveBlob(fetched.blob, fetched.fileName);
  return saved.ok ? undefined : saved.message;
};

/**
 * Downloads the tender's generic quote template, for any supplier. Resolves
 * to what to show when it fails, or undefined.
 */
export const downloadGenericTemplate = async (
  storeId: string,
  tenderId: string,
  tenderNumber: number | undefined,
  draft: boolean
): Promise<string | undefined> => {
  const fetched = await fetchTemplate(
    genericTemplateUrl(storeId, tenderId),
    genericFileName(tenderNumber ?? 0, draft)
  );
  if (fetched.kind === 'error')
    return `${t('error.something-wrong')}: ${fetched.message}`;
  const saved = await saveBlob(fetched.blob, fetched.fileName);
  return saved.ok ? undefined : saved.message;
};

/**
 * The Quote template window (spec/procurement/sourcing ui-surface SR6): For
 * supplier, starting on All suppliers (generic), the DRAFT note in Planning,
 * "No items yet" while the tender has none, the preview of the template's top
 * block and columns with a row per tender line, and Download.
 */
export const QuoteTemplateWindow = (props: {
  suppliers: readonly InvitedSupplier[];
  storeId: string;
  tenderId: string;
  status: TenderStatus;
  onClose: () => void;
}) => {
  // First read on opening the window, under the open Source tab, so read
  // without suspending.
  const [preview] = createResource(
    () => JSON.stringify([props.storeId, props.tenderId]),
    async key => {
      const [storeId, tenderId] = JSON.parse(key) as [string, string];
      const result = await graphqlFetch(TenderQuoteTemplatePreview, {
        storeId,
        tenderId,
      });
      return result.kind === 'success' &&
        result.data.tender.__typename === 'TenderNode' &&
        result.data.tenderLines.__typename === 'TenderLineConnector'
        ? {
            tender: result.data.tender,
            lines: result.data.tenderLines.nodes,
          }
        : undefined;
    }
  );
  const read = () => gated(preview);

  // The generic template is chosen when the window opens.
  const [chosenId, setChosenId] = createSignal(firstSupplierId());
  const chosen = () => props.suppliers.find(row => row.id === chosenId());
  const [downloading, setDownloading] = createSignal(false);
  const [error, setError] = createSignal<string>();

  const lines = () => previewRows(read()?.lines ?? []);
  const columns = () => templateColumns(read()?.tender.incoterm);
  const top = () => {
    const tender = read()?.tender;
    return tender ? topBlock(tender, chosen()) : undefined;
  };
  const sections = () => {
    const tender = read()?.tender;
    return tender ? templateSections(tender) : [];
  };

  const download = async () => {
    const supplier = chosen();
    if (!supplier && chosenId() !== GENERIC_TEMPLATE) return;
    setDownloading(true);
    setError(undefined);
    const message = supplier
      ? await downloadQuoteTemplate(
          props.storeId,
          supplier,
          read()?.tender.number,
          showsDraftNote(props.status)
        )
      : await downloadGenericTemplate(
          props.storeId,
          props.tenderId,
          read()?.tender.number,
          showsDraftNote(props.status)
        );
    setDownloading(false);
    setError(message);
  };

  return (
    <Dialog
      open
      onClose={props.onClose}
      title={t('tender.sourcing.quote-template')}
      size="large"
      width="wide"
      testId="tender-quote-template-window"
      actions={
        <>
          <DialogCloseButton
            onClick={props.onClose}
            data-testid="dialog-button-close"
          />
          <Button
            variant="primary"
            data-testid="dialog-button-download"
            disabled={!canDownload(chosenId(), read()?.lines.length)}
            loading={downloading()}
            onClick={() => void download()}
          >
            {t('button.download')}
          </Button>
        </>
      }
    >
      <Stack>
        <HStack gap="md" align="end" wrap>
          <Select
            label={t('tender.sourcing.for-supplier')}
            options={supplierOptions(props.suppliers)}
            value={chosenId()}
            onValueChange={setChosenId}
            width="long"
            testId="tender-quote-template-supplier"
          />
          <Show when={showsDraftNote(props.status)}>
            <Alert severity="warning" testId="tender-quote-template-draft">
              {t('tender.sourcing.template-draft-note')}
            </Alert>
          </Show>
        </HStack>
        <Show when={error()}>
          <Alert severity="error">{error()}</Alert>
        </Show>
        <Show when={showsNoItems(read()?.lines.length)}>
          <Alert severity="info" testId="tender-quote-template-no-items">
            {t('tender.sourcing.template-no-items')}
          </Alert>
        </Show>
        <Show when={top()}>
          {block => (
            <HStack gap="lg" align="start" wrap>
              <For each={block()}>
                {row => (
                  <LabelledValue label={row.label} variant="field">
                    {row.value}
                  </LabelledValue>
                )}
              </For>
            </HStack>
          )}
        </Show>
        <Show when={!showsNoItems(read()?.lines.length)}>
          <Table label={t('tender.sourcing.quote-template')}>
            <thead>
              <For each={sections()}>
                {row => (
                  <tr>
                    <For each={row}>
                      {section => (
                        <th colSpan={section.span} class={styles.section}>
                          {section.label}
                        </th>
                      )}
                    </For>
                  </tr>
                )}
              </For>
              <tr>
                <For each={columns()}>
                  {column => (
                    <th data-numeric={column.numeric ? '' : undefined}>
                      {column.heading}
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <tbody>
              <For each={lines()}>
                {line => (
                  <tr>
                    <For each={columns()}>
                      {column => (
                        <td data-numeric={column.numeric ? '' : undefined}>
                          {column.value?.(line) ?? ''}
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
          </Table>
        </Show>
      </Stack>
    </Dialog>
  );
};
