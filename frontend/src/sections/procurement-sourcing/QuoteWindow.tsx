import {
  createMemo,
  createResource,
  createSignal,
  For,
  Index,
  Show,
  type JSX,
} from 'solid-js';
import { t } from '@/intl';
import { gated } from '@/api/gated';
import { graphqlFetch } from '@/api/graphql';
import { Button } from '@/ui/elements/buttons/Button';
import {
  CancelButton,
  DialogCloseButton,
} from '@/ui/elements/buttons/StandardButtons';
import { Timeline, TimelineItem } from '@/ui/elements/display/Timeline';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { Text } from '@/ui/elements/typography/Text';
import { FormRow } from '@/ui/layout/Form/FormRow';
import { FormSection } from '@/ui/layout/Form/FormSection';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { TenderDocumentsPanel } from '../procurement/documents/TenderDocumentsPanel';
import { ChangeQuoteWindow } from './ChangeQuoteWindow';
import type { TenderStatus } from './invitedSuppliers';
import {
  canDeleteQuote,
  showsDeleteQuote,
  deleteOutcome,
  deleteQuoteVariables,
  quoteActionsShown,
  quoteChangeLogsFrom,
  quoteChanges,
  quoteSections,
  quoteSubtitle,
  type QuoteDetail,
  type QuoteValue,
} from './quoteDetails';
import { quoteDocumentAccess } from './sourceDocuments';
import {
  DeleteTenderQuote,
  TenderQuoteChanges,
} from './tenderSuppliers.generated';
import { useWindowSaves } from '../procurement/frame/windowSaves';

/**
 * The quote window (spec/procurement/sourcing ui-surface SR4): one quote in
 * full, read only, with its changes from the log, its photos and attachments,
 * and Change quote and Delete quote for a user who may change suppliers'
 * quotes. Opened from a row of the supplier window's quotes table.
 */
export const QuoteWindow = (props: {
  quote: QuoteDetail;
  storeId: string;
  tenderId: string;
  status: TenderStatus;
  canMutate: boolean;
  canChangeQuotes: boolean;
  canViewLog: boolean;
  onClose: () => void;
  /** Called once the quote, its documents or its existence has changed: the
   * supplier's quotes, documents and counts are read again. */
  onChanged: () => void;
}) => {
  const sections = createMemo(() => quoteSections(props.quote));
  const actionsShown = () =>
    quoteActionsShown(props.status, props.canChangeQuotes);
  const documents = () => quoteDocumentAccess(props.status, props.canMutate);

  // The quote's changes, read with "view the log" on opening the window,
  // over an open screen, so read without suspending.
  const [changesData, { refetch: rereadChanges }] = createResource(
    () =>
      props.canViewLog
        ? JSON.stringify([props.storeId, props.quote.id])
        : false,
    async key => {
      const [storeId, quoteId] = JSON.parse(key) as [string, string];
      const result = await graphqlFetch(TenderQuoteChanges, {
        storeId,
        quoteId,
      });
      return result.kind === 'success'
        ? quoteChangeLogsFrom(result.data.activityLogs)
        : undefined;
    }
  );
  const changes = createMemo(() => quoteChanges(gated(changesData) ?? []));

  const [changing, setChanging] = createSignal(false);
  const [askingDelete, setAskingDelete] = createSignal(false);

  const saved = () => {
    void rereadChanges();
    props.onChanged();
  };

  const value = (item: QuoteValue): JSX.Element => (
    <LabelledValue label={item.label} variant="field">
      {item.value}
    </LabelledValue>
  );
  // Two values to a row, as the section lists them.
  const rows = (items: readonly QuoteValue[]): JSX.Element => (
    <Index each={items.filter((_, index) => index % 2 === 0)}>
      {(item, index) => (
        <FormRow>
          {value(item())}
          <Show when={items[index * 2 + 1]}>{next => value(next())}</Show>
        </FormRow>
      )}
    </Index>
  );

  return (
    <>
      <Dialog
        open
        onClose={props.onClose}
        title={props.quote.itemName}
        description={
          <Text variant="subtitle" as="span">
            {quoteSubtitle(props.quote)}
          </Text>
        }
        headerActions={
          <Show when={actionsShown()}>
            <HStack gap="sm" wrap>
              <Button
                variant="secondary"
                data-testid="quote-change"
                onClick={() => setChanging(true)}
              >
                {t('tender.sourcing.change-quote')}
              </Button>
              <Show when={showsDeleteQuote(props.quote)}>
                <Button
                  variant="danger"
                  data-testid="quote-delete"
                  onClick={() => setAskingDelete(true)}
                >
                  {t('tender.sourcing.delete-quote')}
                </Button>
              </Show>
            </HStack>
          </Show>
        }
        headerAlign="start"
        width="form"
        testId="quote-window"
        actions={
          <DialogCloseButton
            onClick={props.onClose}
            data-testid="dialog-button-close"
          />
        }
      >
        <Stack>
          <FormSection
            title={t('tender.sourcing.section-offer')}
            headingLevel="h3"
            heading="group"
          >
            {rows(sections().offer)}
          </FormSection>
          <FormSection
            title={t('tender.sourcing.section-product')}
            headingLevel="h3"
            heading="group"
          >
            {rows(sections().product)}
          </FormSection>
          <FormSection
            title={t('tender.sourcing.section-logistics')}
            headingLevel="h3"
            heading="group"
          >
            {rows(sections().logistics)}
          </FormSection>
          {value(sections().supplierComment)}
          <Show when={changes().length > 0}>
            <FormSection
              title={t('tender.sourcing.changes')}
              headingLevel="h3"
              heading="group"
            >
              <Timeline testId="quote-window-changes">
                <For each={changes()}>
                  {change => (
                    <TimelineItem>
                      <Stack gap="sm">
                        <For each={change.lines}>
                          {line => <Text variant="bodySmall">{line}</Text>}
                        </For>
                      </Stack>
                    </TimelineItem>
                  )}
                </For>
              </Timeline>
            </FormSection>
          </Show>
          <TenderDocumentsPanel
            storeId={props.storeId}
            tenderId={props.tenderId}
            purpose="ITEM_SPECIFIC"
            owner={{ kind: 'quote', tenderQuoteId: props.quote.id }}
            canUpload={documents().canUpload}
            canRemove={documents().canRemove}
            heading={t('tender.sourcing.photos-and-attachments')}
            emptyText={t('tender.sourcing.photos-empty')}
            onChanged={props.onChanged}
            testId="quote-window-documents"
          />
        </Stack>
      </Dialog>
      <Show when={changing()}>
        <ChangeQuoteWindow
          storeId={props.storeId}
          tenderId={props.tenderId}
          quoteId={props.quote.id}
          tenderLineId={props.quote.tenderLineId}
          onClose={() => setChanging(false)}
          onSaved={saved}
        />
      </Show>
      <Show when={askingDelete()}>
        <DeleteQuoteWindow
          storeId={props.storeId}
          quote={props.quote}
          onClose={() => setAskingDelete(false)}
          onDeleted={() => {
            props.onChanged();
            props.onClose();
          }}
        />
      </Show>
    </>
  );
};

/**
 * Delete quote's question (SR4): what goes, the reason, required, and Cancel
 * · Delete. Composed on Dialog, not the ConfirmDialog preset, because it
 * holds the reason and has busy and rejected states.
 */
const DeleteQuoteWindow = (props: {
  storeId: string;
  quote: QuoteDetail;
  onClose: () => void;
  onDeleted: () => void;
}) => {
  const [reason, setReason] = createSignal('');
  const [deleting, setDeleting] = createSignal(false);
  const [rejection, setRejection] = createSignal<string>();
  const track = useWindowSaves('source:delete-quote');

  const confirm = async () => {
    if (!canDeleteQuote(reason(), deleting())) return;
    setDeleting(true);
    setRejection(undefined);
    const result = await track(
      graphqlFetch(
        DeleteTenderQuote,
        deleteQuoteVariables(props.storeId, props.quote.id, reason())
      ),
      sent =>
        sent.kind === 'success' &&
        deleteOutcome(sent.data.deleteTenderQuote).kind === 'deleted'
    );
    setDeleting(false);
    if (result.kind === 'graphqlError') {
      setRejection(result.errors[0]?.message ?? '');
      return;
    }
    if (result.kind !== 'success') return;
    const outcome = deleteOutcome(result.data.deleteTenderQuote);
    if (outcome.kind === 'deleted') {
      props.onClose();
      props.onDeleted();
    } else setRejection(outcome.message);
  };

  return (
    <Dialog
      open
      onClose={props.onClose}
      dismissable={!deleting()}
      title={t('tender.sourcing.delete-quote-title')}
      description={t('tender.sourcing.delete-quote-message', {
        supplier: props.quote.supplierName,
        line: props.quote.lineNumber,
      })}
      testId="quote-delete-window"
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            disabled={deleting()}
            onClick={props.onClose}
          />
          <Button
            variant="danger"
            data-testid="confirmation-modal-ok"
            loading={deleting()}
            disabled={!canDeleteQuote(reason(), deleting())}
            onClick={() => void confirm()}
          >
            {t('button.delete')}
          </Button>
        </>
      }
    >
      <Stack>
        <Show when={rejection()}>
          {message => (
            <Alert severity="error" testId="quote-delete-window-error">
              {message()}
            </Alert>
          )}
        </Show>
        <TextArea
          label={t('tender.sourcing.reason-for-deleting')}
          width="full"
          rows={2}
          required
          value={reason()}
          onInput={event => setReason(event.currentTarget.value)}
          data-testid="quote-delete-reason"
        />
      </Stack>
    </Dialog>
  );
};
