import { createMemo, createSignal, For, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import { homeCurrency, localisedDate, t } from '@/intl';
import { todayCalendarDate } from '@/intl/calendarDate';
import { graphqlFetch } from '@/api/graphql';
import { Button } from '@/ui/elements/buttons/Button';
import {
  CancelButton,
  DialogCloseButton,
} from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { DateField } from '@/ui/elements/inputs/DateField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { Table } from '@/ui/elements/table/Table';
import { Text } from '@/ui/elements/typography/Text';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { ALT_S } from '@/ui/utils/shortcuts';
import {
  UpdateTenderExchangeRates,
  type TenderExchangeRatesFragment,
} from './evaluation.generated';
import {
  canConfirm,
  confirmedText,
  confirmRatesVariables,
  currentRatesPatch,
  dateEdit,
  dateError,
  invertPatch,
  orderRates,
  RATE_MAX_DECIMALS,
  RATE_MIN_DECIMALS,
  rateEdit,
  rateError,
  rateMuted,
  ratesInput,
  rateText,
  rejection,
  startDraft,
  type DraftRate,
  type ExchangeRate,
} from './exchangeRates';
import { useWindowSaves } from '../procurement/frame/windowSaves';

type Rejection = ReturnType<typeof rejection>;

/**
 * The Exchange rates window (spec/procurement/evaluation ui-surface EV3): the
 * tender's rate for each currency, which a user can edit, refresh from open
 * mSupply, invert and confirm. Mount it while open: each opening starts with
 * no changes, and Cancel keeps none of them.
 *
 * `rates` is the tender's rates as last read; `onConfirmed` gets them back as
 * saved and confirmed.
 */
export const ExchangeRatesWindow = (props: {
  storeId: string;
  tenderId: string;
  rates: TenderExchangeRatesFragment | undefined;
  readOnly: boolean;
  onClose: () => void;
  onConfirmed: (rates: TenderExchangeRatesFragment) => void;
}) => {
  const track = useWindowSaves('evaluate:exchange-rates');
  const today = todayCalendarDate();
  const ordered = createMemo(() => orderRates(props.rates?.nodes ?? []));

  // The draft is a store written by path, so typing a rate never rebuilds its
  // row (kdd/solid-reactivity-pitfalls › No remounts on interaction). It
  // holds no rows until Edit rates.
  const [editing, setEditing] = createSignal(false);
  const [draft, setDraft] = createStore<{ rows: DraftRate[] }>({ rows: [] });
  const rowIndex = (currencyId: string) =>
    draft.rows.findIndex(row => row.currencyId === currencyId);

  const [saving, setSaving] = createSignal(false);
  const [rejected, setRejected] = createSignal<Rejection>();

  const patch = (index: number, change: Partial<DraftRate>) => {
    if (index < 0) return;
    setRejected(undefined);
    setDraft('rows', index, change);
  };

  const startEditing = () => {
    setDraft('rows', startDraft(ordered()));
    setEditing(true);
  };

  const useCurrentRates = () => {
    setRejected(undefined);
    ordered().forEach(rate => {
      const index = rowIndex(rate.currencyId);
      if (index >= 0) patch(index, currentRatesPatch(rate, today));
    });
  };

  const invertChangedRates = () => {
    ordered().forEach(rate => {
      const index = rowIndex(rate.currencyId);
      const row = draft.rows[index];
      const change = row && invertPatch(row, rate, today);
      if (change) patch(index, change);
    });
  };

  const confirmDisabled = () =>
    saving() ||
    ordered().length === 0 ||
    (editing() && !canConfirm(draft.rows, ordered(), today));

  const confirm = async () => {
    if (confirmDisabled()) return;
    setSaving(true);
    setRejected(undefined);
    const result = await track(
      graphqlFetch(
        UpdateTenderExchangeRates,
        confirmRatesVariables(
          props.storeId,
          ratesInput(props.tenderId, editing() ? draft.rows : [], ordered())
        )
      ),
      sent =>
        sent.kind === 'success' &&
        sent.data.updateTenderExchangeRates.__typename ===
          'TenderExchangeRatesNode'
    );
    setSaving(false);
    if (result.kind !== 'success') return;
    const response = result.data.updateTenderExchangeRates;
    if (response.__typename === 'TenderExchangeRatesNode') {
      props.onConfirmed(response);
      props.onClose();
      return;
    }
    setRejected(rejection(response.error));
  };

  // A rejection naming a currency shows at that rate's field.
  const rejectedAt = (currencyId: string, field: 'rate' | 'date') => {
    const r = rejected();
    return r?.currencyId === currencyId && r.field === field
      ? r.message
      : undefined;
  };

  return (
    <Dialog
      open
      onClose={() => props.onClose()}
      title={t('tender.evaluation.exchange-rates')}
      width="wide"
      testId="exchange-rates-window"
      actionsLead={
        <Show when={!props.readOnly}>
          <Show
            when={editing()}
            fallback={
              <Button
                variant="secondary"
                data-testid="exchange-rates-edit"
                disabled={ordered().length === 0}
                onClick={startEditing}
              >
                {t('tender.evaluation.edit-rates')}
              </Button>
            }
          >
            <HStack gap="sm">
              <Button
                variant="secondary"
                data-testid="exchange-rates-use-current"
                onClick={useCurrentRates}
              >
                {t('tender.evaluation.use-current-rates')}
              </Button>
              <Button
                variant="secondary"
                data-testid="exchange-rates-invert"
                onClick={invertChangedRates}
              >
                {t('tender.evaluation.invert-changed-rates')}
              </Button>
            </HStack>
          </Show>
        </Show>
      }
      actions={
        <Show
          when={!props.readOnly}
          fallback={
            <DialogCloseButton
              data-testid="dialog-button-close"
              onClick={() => props.onClose()}
            />
          }
        >
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={() => props.onClose()}
          />
          <Button
            variant="primary"
            confirms="plain"
            shortcut={ALT_S}
            data-testid="dialog-button-ok"
            loading={saving()}
            disabled={confirmDisabled()}
            onClick={() => void confirm()}
          >
            {t('tender.evaluation.confirm-rates')}
          </Button>
        </Show>
      }
    >
      <Stack gap="md">
        <Stack gap="sm">
          <Text>
            {t('tender.evaluation.rates-description', {
              currency: homeCurrency(),
            })}
          </Text>
          <Text data-testid="exchange-rates-confirmed">
            {confirmedText(props.rates?.exchangeRatesConfirmedDatetime ?? null)}
          </Text>
        </Stack>
        <Show when={rejected() && !rejected()?.currencyId}>
          <Alert severity="error">{rejected()?.message}</Alert>
        </Show>
        <Table
          label={t('tender.evaluation.exchange-rates')}
          density={editing() ? 'comfortable' : 'compact'}
        >
          <thead>
            <tr>
              <th data-testid="header-currency">{t('label.currency')}</th>
              <th data-numeric data-testid="header-quoteCount">
                {t('tender.quote.quotes')}
              </th>
              <th
                data-numeric
                data-control={editing() || undefined}
                data-testid="header-rate"
              >
                {t('heading.rate')}
              </th>
              <th
                data-control={editing() || undefined}
                data-testid="header-rateDate"
              >
                {t('tender.evaluation.rate-date')}
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={ordered()}>
              {rate => (
                <RateRow
                  rate={rate}
                  row={
                    editing()
                      ? draft.rows[rowIndex(rate.currencyId)]
                      : undefined
                  }
                  today={today}
                  rateRejection={rejectedAt(rate.currencyId, 'rate')}
                  dateRejection={rejectedAt(rate.currencyId, 'date')}
                  onRate={value => {
                    const index = rowIndex(rate.currencyId);
                    const row = draft.rows[index];
                    if (row) patch(index, rateEdit(row, value, rate, today));
                  }}
                  onDate={value =>
                    patch(rowIndex(rate.currencyId), dateEdit(value))
                  }
                />
              )}
            </For>
          </tbody>
        </Table>
      </Stack>
    </Dialog>
  );
};

/** One currency's row: its rate and date as values, or as inputs while the
 *  window is editing. */
const RateRow = (props: {
  rate: ExchangeRate;
  row: DraftRate | undefined;
  today: string;
  rateRejection: string | undefined;
  dateRejection: string | undefined;
  onRate: (value: number | undefined) => void;
  onDate: (value: string | null) => void;
}) => {
  const code = () => props.rate.currency.code;
  const muted = () => rateMuted(props.rate) || undefined;
  return (
    <tr data-testid="table-row">
      <td data-muted={muted()} data-testid="cell-currency">
        {code()}
      </td>
      <td data-numeric data-muted={muted()} data-testid="cell-quoteCount">
        {props.rate.quoteCount}
      </td>
      <Show
        when={props.row}
        fallback={
          <>
            <td data-numeric data-muted={muted()} data-testid="cell-rate">
              {rateText(props.rate.rate)}
            </td>
            <td data-muted={muted()} data-testid="cell-rateDate">
              {localisedDate(props.rate.rateDate)}
            </td>
          </>
        }
      >
        {row => (
          <>
            <td data-control data-testid="cell-rate">
              <NumberField
                label={`${code()} ${t('heading.rate')}`}
                hideLabel
                size="small"
                min={0}
                decimalLimit={RATE_MAX_DECIMALS}
                decimalMin={RATE_MIN_DECIMALS}
                data-testid={`exchange-rate-${code()}`}
                value={row().rate}
                error={rateError(row()) ?? props.rateRejection}
                onChange={value => props.onRate(value)}
              />
            </td>
            <td data-control data-testid="cell-rateDate">
              <DateField
                label={`${code()} ${t('tender.evaluation.rate-date')}`}
                hideLabel
                size="small"
                max={props.today}
                testId={`exchange-rate-date-${code()}`}
                value={row().rateDate}
                error={
                  dateError(row(), props.rate, props.today) ??
                  props.dateRejection
                }
                onChange={value => props.onDate(value)}
              />
            </td>
          </>
        )}
      </Show>
    </tr>
  );
};
