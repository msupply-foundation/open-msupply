import { createMemo, createSignal, For, Index, Show, type JSX } from 'solid-js';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { UploadZone } from '@/ui/elements/inputs/UploadZone';
import type { FileRejection } from '@/ui/elements/inputs/uploadFiles';
import { Table } from '@/ui/elements/table/Table';
import { Text } from '@/ui/elements/typography/Text';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import type { InvitedSupplier, TenderStatus } from './invitedSuppliers';
import {
  canConfirmLoad,
  canLoadQuotes,
  loadedFromLine,
  loadQuotesBody,
  loadQuotesUrl,
  loadRefusal,
  loadReview,
  QUOTE_FILE_ACCEPT,
  quotesLocked,
  sendQuotesFile,
  type LoadRefusal,
  type QuotesFileCheck,
} from './loadQuotes';
import {
  quoteColumns,
  type QuoteTableRow,
  type SupplierQuote,
} from './supplierQuotes';

/**
 * The supplier window's Quotes tab (spec/procurement/sourcing ui-surface SR3):
 * before the tender is marked as sent, what unlocks loading; from then, the
 * upload area for the supplier's returned quote template, the check of a
 * chosen file before anything is kept (load the rest or cancel, and a reason
 * when it replaces quotes), and the supplier's quotes. Loading takes effect at
 * once and doesn't wait for the window's Save.
 */
export const SupplierQuotesTab = (props: {
  supplier: InvitedSupplier;
  storeId: string;
  status: TenderStatus;
  /** The supplier's quotes, once read. */
  quotes: readonly SupplierQuote[];
  canMutate: boolean;
  canChangeQuotes: boolean;
  /** Called once quotes have been kept: the first load on an advertised
   * tender moves it to Responses Received, so the tender is re-read too. */
  onLoaded: () => void;
}) => {
  // The file being checked, and its check, until loaded or cancelled.
  const [review, setReview] = createSignal<{
    file: File;
    check: QuotesFileCheck;
  }>();
  const [refusal, setRefusal] = createSignal<LoadRefusal>();
  const [checking, setChecking] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [reason, setReason] = createSignal('');

  const supplierName = () => props.supplier.supplier.name;
  const shown = () => {
    const current = review();
    return current
      ? { ...loadReview(current.check, supplierName()), check: current.check }
      : undefined;
  };
  const uploadShown = () =>
    canLoadQuotes(props.status, props.supplier.counts.quotes, {
      mutate: props.canMutate,
      changeQuotes: props.canChangeQuotes,
    }) &&
    !review() &&
    refusal()?.severity !== 'warning';
  const loadedFrom = () => loadedFromLine(props.supplier);
  const rows = (): readonly QuoteTableRow[] => shown()?.quotes ?? props.quotes;
  const columns = createMemo(() => quoteColumns());

  const url = (dryRun: boolean) =>
    loadQuotesUrl(props.storeId, props.supplier.id, {
      dryRun,
      timezoneOffset: browserTimezoneOffsetHours(),
    });

  const reset = () => {
    setReview(undefined);
    setRefusal(undefined);
    setReason('');
  };

  const check = async (file: File) => {
    reset();
    setChecking(true);
    const answer = await sendQuotesFile(url(true), loadQuotesBody(file));
    setChecking(false);
    if (answer.kind === 'checked' || answer.kind === 'loaded')
      setReview({ file, check: answer.check });
    else setRefusal(loadRefusal(answer, file.name, supplierName()));
  };

  // One file is checked at a time: the picker takes one, and a drop of
  // several checks only the first.
  const onPick = (accepted: File[], rejected: FileRejection<File>[]) => {
    const file = accepted[0];
    if (file) {
      void check(file);
      return;
    }
    const refused = rejected[0];
    if (refused)
      setRefusal({
        severity: 'error',
        message: t('tender.sourcing.file-unreadable', {
          file: refused.file.name,
        }),
        refusedRows: [],
      });
  };

  const load = async () => {
    const current = review();
    if (!current || !canConfirmLoad(current.check, reason(), loading())) return;
    setLoading(true);
    const answer = await sendQuotesFile(
      url(false),
      loadQuotesBody(current.file, reason())
    );
    setLoading(false);
    if (answer.kind === 'loaded' || answer.kind === 'checked') {
      reset();
      props.onLoaded();
    } else {
      reset();
      setRefusal(loadRefusal(answer, current.file.name, supplierName()));
    }
  };

  const refusedList = (items: readonly string[]): JSX.Element => (
    <Show when={items.length > 0}>
      <ul>
        <Index each={items}>{item => <li>{item()}</li>}</Index>
      </ul>
    </Show>
  );

  return (
    <Show
      when={!quotesLocked(props.status)}
      fallback={
        <Text data-testid="supplier-window-quotes-locked">
          {t('tender.sourcing.quotes-before-sent')}
        </Text>
      }
    >
      <Stack>
        <Show when={loadedFrom()}>
          {line => <Text data-testid="quote-loaded-from">{line()}</Text>}
        </Show>
        <Show when={uploadShown()}>
          <UploadZone
            multiple={false}
            accept={QUOTE_FILE_ACCEPT}
            disabled={checking()}
            onPick={onPick}
            inputTestId="quote-load-input"
          />
        </Show>
        <Show when={refusal()}>
          {current => (
            <Stack gap="sm">
              <Alert severity={current().severity} testId="quote-load-error">
                {current().message}
                {refusedList(current().refusedRows)}
              </Alert>
              <Show when={current().severity === 'warning'}>
                <HStack gap="sm">
                  <CancelButton onClick={reset} />
                </HStack>
              </Show>
            </Stack>
          )}
        </Show>
        <Show when={shown()}>
          {current => (
            <Stack gap="sm" data-testid="quote-load-review">
              <Alert severity="success">{current().matched}</Alert>
              <Show when={current().leftOut}>
                <Alert severity="warning">
                  {current().leftOut}
                  {refusedList(current().refusedRows)}
                </Alert>
              </Show>
              <Show when={current().replaces}>
                <Alert severity="warning">{current().replaces}</Alert>
                <TextArea
                  label={t('tender.sourcing.reason-for-replacing')}
                  width="full"
                  rows={2}
                  required
                  value={reason()}
                  onInput={event => setReason(event.currentTarget.value)}
                  data-testid="quote-load-reason"
                />
              </Show>
              <HStack gap="sm">
                <CancelButton onClick={reset} disabled={loading()} />
                <Button
                  variant="primary"
                  loading={loading()}
                  disabled={
                    !canConfirmLoad(current().check, reason(), loading())
                  }
                  onClick={() => void load()}
                  data-testid="quote-load-confirm"
                >
                  {current().loadLabel}
                </Button>
              </HStack>
            </Stack>
          )}
        </Show>
        <Show
          when={rows().length > 0}
          fallback={
            <Show when={!shown()}>
              <Text>{t('tender.sourcing.no-quotes-yet')}</Text>
            </Show>
          }
        >
          <Table label={t('tender.quote.quotes')}>
            <thead>
              <tr>
                <For each={columns()}>
                  {column => (
                    <th data-numeric={column.numeric ? '' : undefined}>
                      {column.header}
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <tbody>
              <For each={rows()}>
                {row => (
                  <tr>
                    <For each={columns()}>
                      {column => (
                        <td data-numeric={column.numeric ? '' : undefined}>
                          {column.value(row)}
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
    </Show>
  );
};
