import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Index,
  on,
  Show,
  type JSX,
} from 'solid-js';
import { reportUnauthenticated } from '@/auth/authContext';
import { localisedDateTime, t } from '@/intl';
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
import type {
  AdvertisingRoute,
  InvitedSupplier,
  TenderStatus,
} from './invitedSuppliers';
import { QuoteWindow } from './QuoteWindow';
import styles from './SupplierWindow.module.css';
import {
  canConfirmLoad,
  canLoadQuotes,
  quotesFromHsh,
  loadedFromLine,
  loadQuotesBody,
  loadQuotesUrl,
  loadRefusal,
  loadReview,
  pickRefusal,
  QUOTE_FILE_ACCEPT,
  QUOTE_FILE_MAX_BYTES,
  quotesLocked,
  quotesWaitForDeadline,
  quotesTabFocus,
  sendQuotesFile,
  settleLoad,
  type LoadAnswer,
  type LoadRefusal,
  type QuotesFileCheck,
} from './loadQuotes';
import {
  quoteColumns,
  type QuoteTableRow,
  type SupplierQuote,
} from './supplierQuotes';
import { useWindowSaves } from '../procurement/frame/windowSaves';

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
  tenderId: string;
  status: TenderStatus;
  /** On Health Supply Hub, quotes come only from HSH: no template upload. */
  advertisingRoute: AdvertisingRoute | null | undefined;
  /** The tender's response deadline: quotes are uploaded only after it. */
  responseDeadline: string | null | undefined;
  /** The supplier's quotes, once read; undefined until the read lands. */
  quotes: readonly SupplierQuote[] | undefined;
  canMutate: boolean;
  canChangeQuotes: boolean;
  canViewLog: boolean;
  /** Called once quotes have been kept: the first load on an advertised
   * tender moves it to Responses Received, so the tender is re-read too. */
  onLoaded: () => void;
  /** Called once a quote has been changed or deleted, or its documents
   * have: the supplier's quotes, documents and counts are read again. */
  onQuoteChanged: () => void;
}) => {
  // Loading quotes counts for the header's save status; checking a file
  // first keeps nothing, so it doesn't.
  const track = useWindowSaves('source:load-quotes');
  // The quote whose window is open, by id, so it follows a re-read of the
  // quotes and closes once the quote is gone.
  const [openQuoteId, setOpenQuoteId] = createSignal<string>();
  const openQuote = () =>
    props.quotes?.find(quote => quote.id === openQuoteId());
  // The file being checked, and its check, until loaded or cancelled.
  const [review, setReview] = createSignal<{
    file: File;
    check: QuotesFileCheck;
  }>();
  const [refusal, setRefusal] = createSignal<LoadRefusal>();
  const [checking, setChecking] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [reason, setReason] = createSignal('');
  // Set by a load until the quotes are read again: the read still held is
  // from before the load.
  const [rereading, setRereading] = createSignal(false);
  createEffect(
    on(
      () => props.quotes,
      () => setRereading(false),
      { defer: true }
    )
  );

  const supplierName = () => props.supplier.supplier.name;
  const shown = () => {
    const current = review();
    return current
      ? { ...loadReview(current.check, supplierName()), check: current.check }
      : undefined;
  };
  // Quotes downloaded from Health Supply Hub are changed one by one, never
  // replaced by a template, and a tender on HSH gets its quotes only from
  // HSH, so the upload area isn't offered for either.
  const fromHsh = () => quotesFromHsh(props.quotes);
  const uploadShown = () =>
    canLoadQuotes(
      props.status,
      props.supplier.counts.quotes,
      {
        mutate: props.canMutate,
        changeQuotes: props.canChangeQuotes,
      },
      fromHsh() || props.advertisingRoute === 'HSH'
    ) &&
    !review() &&
    refusal()?.severity !== 'warning';
  const loadedFrom = () => loadedFromLine(props.supplier);
  const rows = (): readonly QuoteTableRow[] =>
    shown()?.quotes ?? props.quotes ?? [];
  // "No quotes yet." only once the read has said so, and never for a
  // supplier the tender counts quotes for, whose read may still be on its way.
  const noQuotes = () =>
    !shown() &&
    !rereading() &&
    props.supplier.counts.quotes === 0 &&
    props.quotes !== undefined &&
    props.quotes.length === 0;
  const columns = createMemo(() => quoteColumns());

  // Each step of loading replaces the control the user acted on, so focus is
  // put where the next step is rather than left to fall back to the window.
  let tabRef: HTMLDivElement | undefined;
  let uploadRef: HTMLDivElement | undefined;
  let reasonRef: HTMLTextAreaElement | undefined;
  let confirmRef: HTMLButtonElement | undefined;
  let dismissRef: HTMLButtonElement | undefined;
  const moveFocus = () => {
    const target = quotesTabFocus({
      check: review()?.check,
      reason: reason(),
      refusal: refusal(),
      uploadShown: uploadShown(),
    });
    // Once the step's elements are in the page.
    queueMicrotask(() => {
      const element = {
        reason: reasonRef,
        confirm: confirmRef,
        dismiss: dismissRef,
        upload: uploadRef?.querySelector('button') ?? undefined,
        tab: tabRef,
      }[target];
      (element ?? tabRef)?.focus();
    });
  };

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

  const cancel = () => {
    reset();
    moveFocus();
  };

  /** What a refused or failed answer shows; a signed-out one asks the user to
   * sign in again instead. */
  const refuse = (answer: LoadAnswer, fileName: string) => {
    if (answer.kind === 'signedOut') reportUnauthenticated();
    else if (answer.kind === 'refused' || answer.kind === 'failed')
      setRefusal(loadRefusal(answer, fileName, supplierName()));
  };

  const check = async (file: File) => {
    reset();
    setChecking(true);
    const answer = await sendQuotesFile(url(true), loadQuotesBody(file));
    setChecking(false);
    if (answer.kind === 'checked' || answer.kind === 'loaded')
      setReview({ file, check: answer.check });
    else refuse(answer, file.name);
    moveFocus();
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
    if (refused) {
      setRefusal(pickRefusal(refused));
      moveFocus();
    }
  };

  const load = async () => {
    const current = review();
    if (!current || !canConfirmLoad(current.check, reason(), loading())) return;
    setLoading(true);
    setRefusal(undefined);
    const answer = await track(
      sendQuotesFile(
        url(false),
        loadQuotesBody(
          current.file,
          reason(),
          current.check.quotesLoadedDatetime
        )
      ),
      sent => sent.kind === 'loaded'
    );
    setLoading(false);
    settleLoad(answer, current.file.name, {
      reset,
      refuse,
      reread: () => {
        setRereading(true);
        props.onLoaded();
      },
    });
    moveFocus();
  };

  const itemList = (items: readonly string[]): JSX.Element => (
    <Show when={items.length > 0}>
      <ul>
        <Index each={items}>{item => <li>{item()}</li>}</Index>
      </ul>
    </Show>
  );

  // Read when the tab opens: the line names the deadline, and a load sent
  // after it passes is accepted by the server.
  const waitsFor = () =>
    quotesWaitForDeadline(props.status, props.responseDeadline, new Date());

  return (
    <Show
      when={!quotesLocked(props.status) && !waitsFor()}
      fallback={
        <Text data-testid="supplier-window-quotes-locked">
          {waitsFor()
            ? t('tender.sourcing.quotes-after-deadline', {
                datetime: localisedDateTime(waitsFor()!),
              })
            : t('tender.sourcing.quotes-before-sent')}
        </Text>
      }
    >
      <div ref={tabRef} tabindex="-1">
        <Stack>
          <Show when={loadedFrom()}>
            {line => <Text data-testid="quote-loaded-from">{line()}</Text>}
          </Show>
          <Show when={fromHsh()}>
            <Text data-testid="quote-downloaded-from-hsh">
              {t('tender.sourcing.downloaded-from-hsh')}
            </Text>
          </Show>
          <Show when={uploadShown()}>
            <div ref={uploadRef}>
              <UploadZone
                multiple={false}
                accept={QUOTE_FILE_ACCEPT}
                maxSize={QUOTE_FILE_MAX_BYTES}
                disabled={checking()}
                onPick={onPick}
                inputTestId="quote-load-input"
              />
            </div>
          </Show>
          <Show when={refusal()}>
            {current => (
              <Stack gap="sm">
                <Alert severity={current().severity} testId="quote-load-error">
                  {current().message}
                  {itemList(current().refusedRows)}
                </Alert>
                <Show when={current().severity === 'warning'}>
                  <HStack gap="sm">
                    <CancelButton
                      ref={dismissRef}
                      aria-label={t('tender.sourcing.cancel-loading')}
                      onClick={cancel}
                    />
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
                    {itemList(current().refusedRows)}
                  </Alert>
                </Show>
                <Show when={current().newManufacturers}>
                  {note => (
                    <Alert
                      severity="info"
                      testId="quote-load-new-manufacturers"
                    >
                      {note().heading}
                      {itemList(note().names)}
                    </Alert>
                  )}
                </Show>
                <Show when={current().ambiguousManufacturers}>
                  {note => (
                    <Alert
                      severity="warning"
                      testId="quote-load-ambiguous-manufacturers"
                    >
                      {note().heading}
                      {itemList(note().names)}
                    </Alert>
                  )}
                </Show>
                <Show when={current().replaces}>
                  <Alert severity="warning">{current().replaces}</Alert>
                  <TextArea
                    label={t('tender.sourcing.reason-for-replacing')}
                    width="full"
                    rows={2}
                    required
                    ref={reasonRef}
                    value={reason()}
                    onInput={event => setReason(event.currentTarget.value)}
                    data-testid="quote-load-reason"
                  />
                </Show>
                <HStack gap="sm">
                  <CancelButton
                    aria-label={t('tender.sourcing.cancel-loading')}
                    onClick={cancel}
                    disabled={loading()}
                  />
                  <Button
                    ref={confirmRef}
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
              <Show when={noQuotes()}>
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
                    <tr data-testid="table-row">
                      <For each={columns()}>
                        {column => (
                          <td
                            data-numeric={column.numeric ? '' : undefined}
                            data-testid={`cell-${column.id}`}
                          >
                            {/* A kept quote opens its quote window from its
                                item name; a row still to be loaded has no
                                window. */}
                            <Show
                              when={
                                column.id === 'itemName' && !shown() && row.id
                              }
                              fallback={column.value(row)}
                            >
                              {id => (
                                <button
                                  type="button"
                                  class={styles.quoteOpen}
                                  data-row-link
                                  onClick={() => setOpenQuoteId(id())}
                                >
                                  {column.value(row)}
                                </button>
                              )}
                            </Show>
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
      </div>
      <Show when={openQuote()}>
        {quote => (
          <QuoteWindow
            quote={quote()}
            storeId={props.storeId}
            tenderId={props.tenderId}
            status={props.status}
            canMutate={props.canMutate}
            canChangeQuotes={props.canChangeQuotes}
            canViewLog={props.canViewLog}
            onClose={() => setOpenQuoteId(undefined)}
            onChanged={props.onQuoteChanged}
          />
        )}
      </Show>
    </Show>
  );
};
