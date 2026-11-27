import {
  batch,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  on,
  Show,
  untrack,
  type JSX,
} from 'solid-js';
import { createStore } from 'solid-js/store';
import { localisedDate, t } from '@/intl';
import { todayCalendarDate } from '@/intl/calendarDate';
import { gated } from '@/api/gated';
import { graphqlFetch } from '@/api/graphql';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { DocumentUploadPanel } from '@/ui/elements/display/DocumentUploadPanel';
import {
  CancelButton,
  DialogCloseButton,
  DialogSaveButton,
} from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { DateField } from '@/ui/elements/inputs/DateField';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Tabs, TabList, TabPanel } from '@/ui/elements/tabs/Tabs';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { RecordLink } from '@/ui/elements/typography/RecordLink';
import { Text } from '@/ui/elements/typography/Text';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { TenderDocumentsPanel } from '../procurement/documents/TenderDocumentsPanel';
import { TeamOnlyBadge } from '../procurement/TeamOnlyBadge';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import {
  supplierTemplateAction,
  type AdvertisingRoute,
  type InvitedSupplier,
  type TenderStatus,
} from './invitedSuppliers';
import { downloadQuoteTemplate } from './QuoteTemplateWindow';
import {
  canSave,
  contactName,
  dateErrors,
  detailsFromHsh,
  dateLimits,
  detailsReadOnly,
  draftFrom,
  followSaved,
  openingTab,
  saveOutcome,
  supplierLine,
  hshSupplierLine,
  supplierPageHref,
  updateVariables,
  windowTabs,
  type DateField as DraftDateField,
  type SupplierDraft,
  type SupplierWindowTab,
} from './supplierDetails';
import {
  returnedTemplateRows,
  supplierDocumentCount,
  supplierDocumentsFrom,
  supplierQuotesFrom,
} from './supplierQuotes';
import { supplierDocumentAccess } from './sourceDocuments';
import { SupplierQuotesTab } from './SupplierQuotesTab';
import {
  TenderSupplierContacts,
  TenderSupplierDocumentList,
  TenderSupplierQuotes,
  UpdateTenderSupplier,
} from './tenderSuppliers.generated';
import styles from './SupplierWindow.module.css';
import { useWindowSaves } from '../procurement/frame/windowSaves';

const TEMPLATE_REASON_ID = 'supplier-window-quote-template-reason';
const TEAM_ONLY_ID = 'supplier-window-notes-team-only';

/**
 * The supplier window (spec/procurement/sourcing ui-surface SR3): one invited
 * supplier's header (code, contact details, usual currency, Open supplier,
 * Quote template), its Details tab, kept by Save, and, with the "view
 * suppliers' quotes" ability, its Quotes tab, where quotes are loaded, and its
 * Documents tab.
 */
export const SupplierWindow = (props: {
  supplier: InvitedSupplier;
  storeId: string;
  tenderId: string;
  status: TenderStatus;
  /** How the tender reaches suppliers; blank until it is chosen. */
  advertisingRoute: AdvertisingRoute | null | undefined;
  /** The tender's response deadline: quotes are uploaded only after it. */
  responseDeadline: string | null | undefined;
  tenderNumber: number | undefined;
  /** The tender's lines, once read; undefined while not known. */
  lineCount: number | undefined;
  onClose: () => void;
  onSaved: () => void;
  /** Called once the supplier's quotes are loaded: the supplier and the
   * tender (its status, on the first load) are re-read. */
  onQuotesLoaded: () => void;
}) => {
  const track = useWindowSaves('source:supplier');
  const canMutate = () => hasPermission('TENDER_MUTATE');
  const canViewQuotes = () => hasPermission('TENDER_QUOTE_QUERY');
  const canChangeQuotes = () => hasPermission('TENDER_QUOTE_MUTATE');
  const canViewLog = () => hasPermission('LOG_QUERY');
  const readOnly = () => detailsReadOnly(props.status, canMutate());
  // What HSH fills in for a supplier that responded there is read only.
  const fromHsh = () =>
    detailsFromHsh(props.advertisingRoute, props.supplier.addedBy);
  // The dates are values, not inputs, when nothing here can change them or
  // when HSH filled them in. HSH sends no reference, valid-until date or
  // comment of its own, so those stay editable until the window is read only.
  const datesReadOnly = () => readOnly() || fromHsh();

  // "Today" is the user's day while the window is open.
  const today = todayCalendarDate();
  const saved = (): SupplierDraft => draftFrom(props.supplier);
  // The draft is a store written by field, so typing never rebuilds an input.
  const [draft, setDraft] = createStore<SupplierDraft>(untrack(saved));
  // A re-read of the supplier (after loading quotes fills in its date
  // responded) carries into each field the user hasn't changed.
  createEffect(
    on(saved, (next, previous) => {
      if (previous) setDraft(followSaved(draft, previous, next));
    })
  );
  const [tab, setTab] = createSignal<SupplierWindowTab>(
    untrack(() => openingTab(props.supplier.counts.quotes, canViewQuotes()))
  );
  // The window opens at its content's height and keeps it from the first
  // switch of tab on, so it doesn't jump between tabs. Turned on with the
  // switch, so the height is measured before the new tab replaces the old.
  const [heightHeld, setHeightHeld] = createSignal(false);
  const switchTab = (value: SupplierWindowTab) =>
    batch(() => {
      setHeightHeld(true);
      setTab(value);
    });
  const [saving, setSaving] = createSignal(false);
  const [serverError, setServerError] = createSignal<{
    field?: DraftDateField;
    message: string;
  }>();
  const [downloading, setDownloading] = createSignal(false);

  const edit = <K extends keyof SupplierDraft>(
    field: K,
    value: SupplierDraft[K]
  ) => {
    setServerError(undefined);
    setDraft(field, value);
  };

  const limits = () => dateLimits(draft, today);
  const errors = () => dateErrors(draft, saved(), today);
  const fieldError = (field: DraftDateField) =>
    errors()[field] ??
    (serverError()?.field === field ? serverError()?.message : undefined);
  const saveEnabled = () =>
    canSave(draft, saved(), today, readOnly(), saving()) &&
    !serverError()?.field;

  const template = () => supplierTemplateAction(props.lineCount);

  // The supplier's contact, for the line under its name. First read on
  // opening the window, under the open Source tab, so read without
  // suspending; the line goes without it until it is read.
  const [contacts] = createResource(
    () => JSON.stringify([props.storeId, props.supplier.supplier.id]),
    async key => {
      const [storeId, nameId] = JSON.parse(key) as [string, string];
      const result = await graphqlFetch(TenderSupplierContacts, {
        storeId,
        nameId,
      });
      return result.kind === 'success' &&
        result.data.contacts.__typename === 'ContactConnector'
        ? contactName(result.data.contacts.nodes)
        : undefined;
    }
  );

  // The supplier's quotes and documents, read only with the "view suppliers'
  // quotes" ability. First read on opening the window, under the open Source
  // tab, so read without suspending.
  const readKey = () =>
    canViewQuotes()
      ? JSON.stringify([props.storeId, props.tenderId, props.supplier.id])
      : false;
  const [quotesData, { refetch: refetchQuotes }] = createResource(
    readKey,
    async key => {
      const [storeId, tenderId, tenderSupplierId] = JSON.parse(key) as [
        string,
        string,
        string,
      ];
      const result = await graphqlFetch(TenderSupplierQuotes, {
        storeId,
        tenderId,
        tenderSupplierId,
      });
      return result.kind === 'success'
        ? supplierQuotesFrom(result.data.tenderQuotes)
        : undefined;
    }
  );
  const [documentsData, { refetch: refetchDocuments }] = createResource(
    readKey,
    async key => {
      const [storeId, tenderId, tenderSupplierId] = JSON.parse(key) as [
        string,
        string,
        string,
      ];
      const result = await graphqlFetch(TenderSupplierDocumentList, {
        storeId,
        tenderId,
        tenderSupplierId,
      });
      return result.kind === 'success'
        ? supplierDocumentsFrom(result.data.tenderSupplierDocuments)
        : undefined;
    }
  );
  const quotes = () => gated(quotesData);
  const documentCount = () => {
    const documents = gated(documentsData);
    return documents ? supplierDocumentCount(documents) : undefined;
  };
  // Built once per read of the documents, so the panel is handed the same
  // rows until they are read again.
  const returnedTemplates = createMemo(() =>
    returnedTemplateRows(gated(documentsData) ?? [])
  );

  const supplierDocuments = () =>
    supplierDocumentAccess(props.status, canMutate());

  /** After quotes are loaded, changed or deleted: the supplier's quotes and
   * documents, and the Source tab's counts, are read again. */
  const quotesLoaded = () => {
    void refetchQuotes();
    void refetchDocuments();
    props.onQuotesLoaded();
  };

  const save = async () => {
    if (!saveEnabled()) return;
    setSaving(true);
    setServerError(undefined);
    const result = await track(
      graphqlFetch(
        UpdateTenderSupplier,
        updateVariables(
          props.storeId,
          props.supplier.id,
          { ...draft },
          saved(),
          browserTimezoneOffsetHours()
        )
      ),
      sent =>
        sent.kind === 'success' &&
        saveOutcome(sent.data.updateTenderSupplier, draft).kind === 'saved'
    );
    setSaving(false);
    if (result.kind === 'graphqlError') {
      setServerError({ message: result.errors[0]?.message ?? '' });
      return;
    }
    if (result.kind !== 'success') return;
    const outcome = saveOutcome(result.data.updateTenderSupplier, draft);
    if (outcome.kind === 'saved') {
      props.onSaved();
      props.onClose();
    } else if (outcome.kind === 'field') {
      switchTab('details');
      setServerError({ field: outcome.field, message: outcome.message });
    } else setServerError({ message: outcome.message });
  };

  const downloadTemplate = async () => {
    setDownloading(true);
    setServerError(undefined);
    const message = await downloadQuoteTemplate(
      props.storeId,
      props.supplier,
      props.tenderNumber,
      props.status === 'PLANNING'
    );
    setDownloading(false);
    if (message) setServerError({ message });
  };

  const dateValue = (
    label: string,
    value: string | null,
    testId: string
  ): JSX.Element => (
    <LabelledValue label={label} variant="field" data-testid={testId}>
      {value ? localisedDate(value) : ''}
    </LabelledValue>
  );
  const textValue = (
    label: string,
    value: string | null,
    testId: string
  ): JSX.Element => (
    <LabelledValue label={label} variant="field" data-testid={testId}>
      {value ?? ''}
    </LabelledValue>
  );

  return (
    <Dialog
      open
      onClose={props.onClose}
      title={props.supplier.supplier.name}
      description={
        <>
          <Text
            variant="subtitle"
            as="span"
            class={styles.subtitle}
            data-testid="supplier-window-contact"
          >
            {supplierLine(
              props.supplier.supplier,
              gated(contacts),
              (quotes() ?? []).map(quote => quote.currencyCode)
            )}
          </Text>
          {/* HSH details, for a supplier linked to Health Supply Hub, on a
              line of their own: <br /> not a block, as the Dialog renders the
              description inside a <p>. */}
          <Show when={hshSupplierLine(props.supplier.supplier)}>
            {line => (
              <>
                <br />
                <Text
                  variant="subtitle"
                  as="span"
                  class={styles.subtitle}
                  data-testid="supplier-window-hsh"
                >
                  {line()}
                </Text>
              </>
            )}
          </Show>
        </>
      }
      headerActions={
        <HStack gap="md" wrap>
          <RecordLink
            href={supplierPageHref(props.storeId, props.supplier.supplier.id)}
            testId="supplier-window-open-supplier"
          >
            {t('tender.sourcing.open-supplier')}
          </RecordLink>
          <Show when={props.advertisingRoute !== 'HSH'}>
            <Button
              variant="secondary"
              data-testid="supplier-window-quote-template"
              disabled={!!template().disabledReason}
              loading={downloading()}
              aria-describedby={
                template().disabledReason ? TEMPLATE_REASON_ID : undefined
              }
              onClick={() => void downloadTemplate()}
            >
              {template().label}
            </Button>
            {/* A disabled button can't carry its reason itself, so it sits
              beside the button as text the button is described by. */}
            <Show when={template().disabledReason}>
              <Text as="span" variant="bodySmall" id={TEMPLATE_REASON_ID}>
                {template().disabledReason}
              </Text>
            </Show>
          </Show>
        </HStack>
      }
      headerAlign="start"
      width="wide"
      // Sized to its content (SR3 layout), and held from the first switch of
      // tab on, so it keeps one height across the tabs.
      holdHeight={heightHeld()}
      testId="supplier-window"
      dismissable={!saving()}
      actions={
        <Show
          when={!readOnly()}
          fallback={
            <DialogCloseButton
              onClick={props.onClose}
              data-testid="dialog-button-close"
            />
          }
        >
          <CancelButton
            onClick={props.onClose}
            disabled={saving()}
            data-testid="dialog-button-cancel"
          />
          <DialogSaveButton
            loading={saving()}
            disabled={!saveEnabled()}
            onClick={() => void save()}
            data-testid="dialog-button-save"
          />
        </Show>
      }
    >
      <Stack>
        <Show when={serverError() && !serverError()?.field}>
          <Alert severity="error">{serverError()?.message}</Alert>
        </Show>
        <Tabs
          value={tab()}
          onValueChange={value => switchTab(value as SupplierWindowTab)}
        >
          <TabList
            tabs={windowTabs(
              props.supplier.counts.quotes,
              canViewQuotes(),
              documentCount()
            )}
          />
          <TabPanel value="details">
            <Stack class={styles.details}>
              {/* Read-only fields are values, not disabled inputs
                  (ui-standards detail views). */}
              <div class={styles.dateRow}>
                <Show
                  when={!datesReadOnly()}
                  fallback={
                    <>
                      {dateValue(
                        t('tender.sourcing.date-sent'),
                        draft.dateSent,
                        'supplier-window-date-sent'
                      )}
                      {dateValue(
                        t('tender.sourcing.date-responded'),
                        draft.dateResponded,
                        'supplier-window-date-responded'
                      )}
                    </>
                  }
                >
                  <DateField
                    label={t('tender.sourcing.date-sent')}
                    width="full"
                    value={draft.dateSent}
                    max={limits().dateSent.max}
                    error={fieldError('dateSent')}
                    onChange={value => edit('dateSent', value)}
                    testId="supplier-window-date-sent"
                  />
                  <DateField
                    label={t('tender.sourcing.date-responded')}
                    width="full"
                    value={draft.dateResponded}
                    min={limits().dateResponded.min}
                    max={limits().dateResponded.max}
                    error={fieldError('dateResponded')}
                    onChange={value => edit('dateResponded', value)}
                    testId="supplier-window-date-responded"
                  />
                </Show>
                <Show
                  when={!readOnly()}
                  fallback={
                    <>
                      {textValue(
                        t('tender.sourcing.their-reference'),
                        draft.supplierReference,
                        'supplier-window-reference'
                      )}
                      {dateValue(
                        t('tender.sourcing.quote-valid-until'),
                        draft.validUntilDate,
                        'supplier-window-valid-until'
                      )}
                    </>
                  }
                >
                  <TextField
                    label={t('tender.sourcing.their-reference')}
                    width="full"
                    value={draft.supplierReference ?? ''}
                    onInput={event =>
                      edit('supplierReference', event.currentTarget.value)
                    }
                    data-testid="supplier-window-reference"
                  />
                  <DateField
                    label={t('tender.sourcing.quote-valid-until')}
                    width="full"
                    value={draft.validUntilDate}
                    min={limits().validUntilDate.min}
                    error={fieldError('validUntilDate')}
                    onChange={value => edit('validUntilDate', value)}
                    testId="supplier-window-valid-until"
                  />
                </Show>
              </div>
              <Show
                when={!readOnly()}
                fallback={textValue(
                  t('label.supplier-comment'),
                  draft.supplierComment,
                  'supplier-window-supplier-comment'
                )}
              >
                <TextArea
                  label={t('label.supplier-comment')}
                  width="full"
                  rows={3}
                  helperText={t('tender.sourcing.supplier-comment-hint')}
                  value={draft.supplierComment ?? ''}
                  onInput={event =>
                    edit('supplierComment', event.currentTarget.value)
                  }
                  data-testid="supplier-window-supplier-comment"
                />
              </Show>
              <Show when={fromHsh()}>
                <Text
                  variant="bodySmall"
                  data-testid="supplier-window-from-hsh"
                >
                  {t('tender.sourcing.dates-from-hsh')}
                </Text>
              </Show>
              <Show
                when={!readOnly()}
                fallback={
                  <LabelledValue
                    label={
                      <span class={styles.taggedLabel}>
                        {t('label.notes')}
                        <TeamOnlyBadge />
                      </span>
                    }
                    variant="field"
                    data-testid="supplier-window-notes"
                  >
                    {draft.notes ?? ''}
                  </LabelledValue>
                }
              >
                <TextArea
                  label={t('label.notes')}
                  // The tag sits beside the label, out of the box's name, and
                  // describes the box, as the hint under it used to.
                  labelInfo={
                    <span class={styles.labelTag}>
                      <TeamOnlyBadge id={TEAM_ONLY_ID} />
                    </span>
                  }
                  aria-describedby={TEAM_ONLY_ID}
                  width="full"
                  rows={3}
                  placeholder={t('tender.sourcing.notes-placeholder')}
                  value={draft.notes ?? ''}
                  onInput={event => edit('notes', event.currentTarget.value)}
                  data-testid="supplier-window-notes"
                />
              </Show>
            </Stack>
          </TabPanel>
          <TabPanel value="quotes">
            <SupplierQuotesTab
              supplier={props.supplier}
              storeId={props.storeId}
              tenderId={props.tenderId}
              status={props.status}
              advertisingRoute={props.advertisingRoute}
              responseDeadline={props.responseDeadline}
              quotes={quotes()}
              canMutate={canMutate()}
              canChangeQuotes={canChangeQuotes()}
              canViewLog={canViewLog()}
              onLoaded={quotesLoaded}
              onQuoteChanged={quotesLoaded}
            />
          </TabPanel>
          <TabPanel value="documents">
            <Stack>
              <TenderDocumentsPanel
                storeId={props.storeId}
                tenderId={props.tenderId}
                purpose="FROM_SUPPLIER"
                owner={{
                  kind: 'supplier',
                  tenderSupplierId: props.supplier.id,
                }}
                canUpload={supplierDocuments().canUpload}
                canRemove={supplierDocuments().canRemove}
                emptyText={t('tender.sourcing.supplier-documents-empty')}
                onChanged={() => void refetchDocuments()}
                testId="supplier-window-documents"
              />
              <Show when={returnedTemplates().length > 0}>
                <Stack data-testid="supplier-window-returned-templates">
                  <DocumentUploadPanel
                    documents={returnedTemplates()}
                    versioned
                    canUpload={false}
                    listHeading={t('tender.sourcing.returned-templates')}
                  />
                </Stack>
              </Show>
            </Stack>
          </TabPanel>
        </Tabs>
      </Stack>
    </Dialog>
  );
};
