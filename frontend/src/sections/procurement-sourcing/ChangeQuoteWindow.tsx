import {
  createResource,
  createSignal,
  Show,
  untrack,
  type JSX,
} from 'solid-js';
import { createStore } from 'solid-js/store';
import { t } from '@/intl';
import { gated } from '@/api/gated';
import { graphqlFetch } from '@/api/graphql';
import { currenciesResource } from '@/domain/currency';
import {
  CancelButton,
  DialogSaveButton,
} from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { InfoTooltip } from '@/ui/elements/feedback/InfoTooltip';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Select, type SelectOption } from '@/ui/elements/selectors/Select';
import { FormRow } from '@/ui/layout/Form/FormRow';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  canSaveQuote,
  PRICE_DECIMAL_PLACES,
  quoteChange,
  quoteDraft,
  quoteFieldErrors,
  saveOutcome,
  type QuoteDraft,
  type QuoteField,
} from './changeQuote';
import { deliveryMethodText, type QuoteDetail } from './quoteDetails';
import {
  TenderLineQuotes,
  UpdateTenderQuote,
} from './tenderSuppliers.generated';

/**
 * The Change quote window (spec/procurement/sourcing ui-surface SR5): the
 * supplier's offer as fields, a required reason, and Save, enabled once a
 * field has changed and a reason is given. Opened by the quote window and by
 * the Evaluate line page's Change quote, each with the quote's id and its
 * tender line, by which it reads the quote. A rejected value is shown at its
 * field and the window stays open with what was typed.
 */
export const ChangeQuoteWindow = (props: {
  storeId: string;
  tenderId: string;
  quoteId: string;
  tenderLineId: string;
  onClose: () => void;
  /** Called with the quote as saved; the window then closes. */
  onSaved: (quote: QuoteDetail) => void;
}) => {
  // Read on opening the window, over an open screen, so read without
  // suspending.
  const [data] = createResource(
    () =>
      JSON.stringify([
        props.storeId,
        props.tenderId,
        props.tenderLineId,
        props.quoteId,
      ]),
    async key => {
      const [storeId, tenderId, tenderLineId, quoteId] = JSON.parse(key) as [
        string,
        string,
        string,
        string,
      ];
      const result = await graphqlFetch(TenderLineQuotes, {
        storeId,
        tenderId,
        tenderLineId,
      });
      if (result.kind !== 'success') return undefined;
      const quotes = result.data.tenderQuotes;
      return quotes.__typename === 'TenderQuoteConnector'
        ? (quotes.nodes.find(quote => quote.id === quoteId) ?? null)
        : null;
    }
  );
  const quote = () => gated(data) ?? undefined;
  const [saving, setSaving] = createSignal(false);

  return (
    <Show
      when={quote()}
      fallback={
        <Dialog
          open
          onClose={props.onClose}
          title={t('tender.sourcing.change-quote')}
          width="form"
          testId="quote-change-window"
          actions={
            <CancelButton
              onClick={props.onClose}
              data-testid="dialog-button-cancel"
            />
          }
        >
          <Show
            when={data.state === 'ready' && data() === null}
            fallback={<Spinner />}
          >
            <Alert severity="error">{t('app.not-found')}</Alert>
          </Show>
        </Dialog>
      }
    >
      {current => (
        <ChangeQuoteForm
          storeId={props.storeId}
          quote={current()}
          saving={saving()}
          setSaving={setSaving}
          onClose={props.onClose}
          onSaved={props.onSaved}
        />
      )}
    </Show>
  );
};

const ChangeQuoteForm = (props: {
  storeId: string;
  quote: QuoteDetail;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onClose: () => void;
  onSaved: (quote: QuoteDetail) => void;
}) => {
  // The draft is a store written by field, so typing never rebuilds an
  // input. It opens with the quote as read, and a re-read doesn't touch it.
  const [draft, setDraft] = createStore<QuoteDraft>(
    untrack(() => quoteDraft(props.quote))
  );
  const [reason, setReason] = createSignal('');
  const [serverError, setServerError] = createSignal<{
    field?: QuoteField | 'reason';
    message: string;
  }>();

  const edit = <K extends QuoteField>(field: K, value: QuoteDraft[K]) => {
    if (serverError()?.field === field) setServerError(undefined);
    setDraft(field, value);
  };
  const errors = () => quoteFieldErrors(draft);
  const fieldError = (field: QuoteField): string | undefined =>
    errors()[field] ??
    (serverError()?.field === field ? serverError()?.message : undefined);
  const saveEnabled = () =>
    canSaveQuote(props.quote, draft, reason(), props.saving);

  const save = async () => {
    const input = quoteChange(props.quote, { ...draft }, reason());
    if (!saveEnabled() || !input) return;
    props.setSaving(true);
    setServerError(undefined);
    const result = await graphqlFetch(UpdateTenderQuote, {
      storeId: props.storeId,
      input,
    });
    props.setSaving(false);
    if (result.kind === 'graphqlError') {
      setServerError({ message: result.errors[0]?.message ?? '' });
      return;
    }
    if (result.kind !== 'success') return;
    const outcome = saveOutcome(result.data.updateTenderQuote);
    switch (outcome.kind) {
      case 'saved':
        props.onSaved(outcome.quote);
        props.onClose();
        return;
      case 'field':
        setServerError({ field: outcome.field, message: outcome.message });
        return;
      case 'reason':
        setServerError({ field: 'reason', message: outcome.message });
        return;
      case 'rejected':
        setServerError({ message: outcome.message });
    }
  };

  // The currencies on offer: open mSupply's active ones, and the quote's own
  // if it is no longer active.
  const currencyOptions = (): SelectOption[] => {
    const options = currenciesResource
      .noSuspense()
      .map(currency => ({ value: currency.id, label: currency.code }));
    return options.some(option => option.value === props.quote.currencyId)
      ? options
      : [
          { value: props.quote.currencyId, label: props.quote.currencyCode },
          ...options,
        ];
  };
  const deliveryOptions = (): SelectOption[] =>
    (['SEA', 'AIR', 'ROAD'] as const).map(method => ({
      value: method,
      label: deliveryMethodText(method),
    }));
  const isDeliveryMethod = (
    value: string
  ): value is NonNullable<QuoteDraft['deliveryMethod']> =>
    value === 'SEA' || value === 'AIR' || value === 'ROAD';

  // Named after its field, so the hint buttons are told apart by tab order and
  // by a screen reader's button list.
  const hint = (text: string, field: string): JSX.Element => (
    <InfoTooltip
      text={text}
      label={t('label.more-information-about', { name: field })}
    />
  );

  return (
    <Dialog
      open
      onClose={props.onClose}
      title={t('tender.sourcing.change-quote-title', {
        supplier: props.quote.supplierName,
      })}
      width="form"
      testId="quote-change-window"
      dismissable={!props.saving}
      actions={
        <>
          <CancelButton
            onClick={props.onClose}
            disabled={props.saving}
            data-testid="dialog-button-cancel"
          />
          <DialogSaveButton
            loading={props.saving}
            disabled={!saveEnabled()}
            onClick={() => void save()}
            data-testid="dialog-button-save"
          />
        </>
      }
    >
      <Stack>
        <Alert severity="info">
          {t('tender.sourcing.change-quote-notice')}
        </Alert>
        <Show when={serverError() && !serverError()?.field}>
          <Alert severity="error" testId="quote-change-error">
            {serverError()?.message}
          </Alert>
        </Show>
        <FormRow>
          <TextField
            label={t('label.supplier-reference')}
            labelInfo={hint(
              t('tender.quote.hint-supplier-reference'),
              t('label.supplier-reference')
            )}
            width="full"
            value={draft.supplierReference}
            onInput={event =>
              edit('supplierReference', event.currentTarget.value)
            }
            data-testid="quote-field-supplierReference"
          />
          <NumberField
            label={t('tender.quote.offered-packs')}
            labelInfo={hint(
              t('tender.quote.hint-offered-packs'),
              t('tender.quote.offered-packs')
            )}
            width="full"
            required
            decimalLimit={2}
            value={draft.offeredNumberOfPacks}
            error={fieldError('offeredNumberOfPacks')}
            onChange={value => edit('offeredNumberOfPacks', value)}
            data-testid="quote-field-offeredNumberOfPacks"
          />
        </FormRow>
        <FormRow>
          <NumberField
            label={t('tender.quote.offered-pack-size')}
            labelInfo={hint(
              t('tender.quote.hint-offered-pack-size'),
              t('tender.quote.offered-pack-size')
            )}
            width="full"
            required
            decimalLimit={2}
            value={draft.offeredPackSize}
            error={fieldError('offeredPackSize')}
            onChange={value => edit('offeredPackSize', value)}
            data-testid="quote-field-offeredPackSize"
          />
          <NumberField
            label={t('label.price-per-pack')}
            labelInfo={hint(
              t('tender.quote.hint-price-per-pack'),
              t('label.price-per-pack')
            )}
            width="full"
            required
            decimalLimit={PRICE_DECIMAL_PLACES}
            value={draft.pricePerPack}
            error={fieldError('pricePerPack')}
            onChange={value => edit('pricePerPack', value)}
            data-testid="quote-field-pricePerPack"
          />
        </FormRow>
        <FormRow>
          <Select
            label={t('label.currency')}
            labelInfo={hint(
              t('tender.quote.hint-currency'),
              t('label.currency')
            )}
            width="full"
            required
            options={currencyOptions()}
            value={draft.currencyId}
            error={fieldError('currencyId')}
            onValueChange={value => edit('currencyId', value)}
            testId="quote-field-currencyId"
          />
          <TextField
            label={t('label.manufacturer')}
            labelInfo={hint(
              t('tender.quote.hint-manufacturer'),
              t('label.manufacturer')
            )}
            width="full"
            required
            value={draft.manufacturer}
            error={fieldError('manufacturer')}
            onInput={event => edit('manufacturer', event.currentTarget.value)}
            data-testid="quote-field-manufacturer"
          />
        </FormRow>
        <FormRow>
          <TextField
            label={t('tender.quote.brand')}
            labelInfo={hint(
              t('tender.quote.hint-brand'),
              t('tender.quote.brand')
            )}
            width="full"
            value={draft.brandName}
            onInput={event => edit('brandName', event.currentTarget.value)}
            data-testid="quote-field-brandName"
          />
          <TextField
            label={t('tender.quote.country-of-origin')}
            labelInfo={hint(
              t('tender.quote.hint-country-of-origin'),
              t('tender.quote.country-of-origin')
            )}
            width="full"
            value={draft.countryOfOrigin}
            onInput={event =>
              edit('countryOfOrigin', event.currentTarget.value)
            }
            data-testid="quote-field-countryOfOrigin"
          />
        </FormRow>
        <FormRow>
          <TextField
            label={t('tender.quote.shelf-life-or-expiry')}
            labelInfo={hint(
              t('tender.quote.hint-shelf-life-or-expiry'),
              t('tender.quote.shelf-life-or-expiry')
            )}
            width="full"
            required
            value={draft.shelfLife}
            error={fieldError('shelfLife')}
            onInput={event => edit('shelfLife', event.currentTarget.value)}
            data-testid="quote-field-shelfLife"
          />
          <NumberField
            label={t('tender.quote.manufacturer-lead-time')}
            labelInfo={hint(
              t('tender.quote.hint-manufacturer-lead-time'),
              t('tender.quote.manufacturer-lead-time')
            )}
            width="full"
            required
            value={draft.manufacturerLeadTimeWeeks}
            error={fieldError('manufacturerLeadTimeWeeks')}
            onChange={value => edit('manufacturerLeadTimeWeeks', value)}
            data-testid="quote-field-manufacturerLeadTimeWeeks"
          />
        </FormRow>
        <FormRow>
          <NumberField
            label={t('tender.quote.delivery-time')}
            labelInfo={hint(
              t('tender.quote.hint-delivery-time'),
              t('tender.quote.delivery-time')
            )}
            width="full"
            required
            value={draft.deliveryTimeWeeks}
            error={fieldError('deliveryTimeWeeks')}
            onChange={value => edit('deliveryTimeWeeks', value)}
            data-testid="quote-field-deliveryTimeWeeks"
          />
          <Select
            label={t('tender.quote.delivery-method')}
            labelInfo={hint(
              t('tender.quote.hint-delivery-method'),
              t('tender.quote.delivery-method')
            )}
            width="full"
            // A quote from Health Supply Hub can have none: it stays blank
            // until one is chosen, so changing another detail doesn't need
            // one.
            required={props.quote.deliveryMethod !== null}
            placeholder={t('tender.quote.delivery-method-not-given')}
            options={deliveryOptions()}
            value={draft.deliveryMethod ?? undefined}
            onValueChange={value => {
              if (isDeliveryMethod(value)) edit('deliveryMethod', value);
            }}
            testId="quote-field-deliveryMethod"
          />
        </FormRow>
        <TextArea
          label={t('tender.quote.lead-time-comment')}
          labelInfo={hint(
            t('tender.quote.hint-lead-time-comment'),
            t('tender.quote.lead-time-comment')
          )}
          width="full"
          rows={2}
          value={draft.leadTimeComment}
          onInput={event => edit('leadTimeComment', event.currentTarget.value)}
          data-testid="quote-field-leadTimeComment"
        />
        <TextArea
          label={t('label.supplier-comment')}
          labelInfo={hint(
            t('tender.quote.hint-supplier-comment'),
            t('label.supplier-comment')
          )}
          width="full"
          rows={2}
          value={draft.supplierComment}
          onInput={event => edit('supplierComment', event.currentTarget.value)}
          data-testid="quote-field-supplierComment"
        />
        <TextArea
          label={t('tender.sourcing.reason-for-change')}
          width="full"
          rows={2}
          required
          placeholder={t('tender.sourcing.reason-for-change-placeholder')}
          value={reason()}
          error={
            serverError()?.field === 'reason'
              ? serverError()?.message
              : undefined
          }
          onInput={event => {
            if (serverError()?.field === 'reason') setServerError(undefined);
            setReason(event.currentTarget.value);
          }}
          data-testid="quote-change-reason"
        />
      </Stack>
    </Dialog>
  );
};
