import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { todayCalendarDate } from '@/intl/calendarDate';
import { generateUUID } from '@/uuid';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { ActiveToggle } from '../shared/ActiveStatus';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  InsertCentralCurrency,
  UpdateCentralCurrency,
} from './currencies.generated';
import {
  canSaveCurrency,
  draftFromCurrency,
  insertCurrencyOutcome,
  insertInput,
  newCurrencyDraft,
  setHome,
  updateCurrencyOutcome,
  updateInput,
  type Currency,
  type CurrencyDraft,
  type CurrencyField,
} from './currencyEditor';

/*
 * Add a currency, or change one: its code, its rate against the home
 * currency, whether it is the home currency, and whether it is active (a
 * currency is never deleted). Saved when the user confirms; a rule the server
 * names shows its message beside the field it concerns.
 */
export const CurrencyEditDialog = (props: {
  storeId: string;
  /** The currency being changed; absent to add one. */
  currency?: Currency;
  /** The current home currency's code, if there is one. */
  homeCode: string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<CurrencyDraft>(
    untrack(() =>
      props.currency
        ? draftFromCurrency(props.currency)
        : newCurrencyDraft(generateUUID(), props.homeCode !== undefined)
    )
  );
  // The home currency stays home until another takes the flag.
  const wasHome = untrack(() => props.currency?.isHomeCurrency ?? false);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: CurrencyField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: CurrencyField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const changed = (next: CurrencyDraft, field: CurrencyField) => {
    setDraft(next);
    // Changing the field a message is about clears it.
    if (error()?.field === field) setError(undefined);
  };

  const show = (outcome: SaveOutcome<CurrencyField>) => {
    switch (outcome.kind) {
      case 'saved':
        props.onSaved();
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.currencies.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveCurrency(draft())) return;
    setSaving(true);
    setError(undefined);
    const today = todayCalendarDate();
    const currency = props.currency;
    const outcome = currency
      ? updateCurrencyOutcome(
          await graphqlFetch(UpdateCentralCurrency, {
            storeId: props.storeId,
            input: updateInput(currency, draft()),
            today,
          })
        )
      : insertCurrencyOutcome(
          await graphqlFetch(InsertCentralCurrency, {
            storeId: props.storeId,
            input: insertInput(draft()),
            today,
          })
        );
    setSaving(false);
    show(outcome);
  };

  return (
    <RecordEditDialog
      title={
        props.currency
          ? t('configure.currencies.edit-title')
          : t('configure.currencies.add')
      }
      testId="currency-edit-modal"
      saving={saving()}
      canSave={canSaveCurrency(draft())}
      error={errorOn('form')}
      errorTestId="currency-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.code')} required>
        <TextField
          label={t('label.code')}
          hideLabel
          required
          width="short"
          data-testid="currency-code-input"
          errorTestId="currency-code-error"
          disabled={saving()}
          value={draft().code}
          helperText={t('configure.currencies.code-help')}
          error={errorOn('code')}
          onInput={e =>
            changed({ ...draft(), code: e.currentTarget.value }, 'code')
          }
        />
      </FieldRow>
      <FieldRow label={t('configure.currencies.rate')} required>
        <NumberField
          label={t('configure.currencies.rate')}
          hideLabel
          width="short"
          decimalLimit={6}
          data-testid="currency-rate-input"
          errorTestId="currency-rate-error"
          disabled={saving() || draft().isHomeCurrency}
          value={draft().rate}
          helperText={
            props.homeCode && !draft().isHomeCurrency
              ? t('configure.currencies.rate-help', { home: props.homeCode })
              : undefined
          }
          error={errorOn('rate')}
          onChange={rate => changed({ ...draft(), rate }, 'rate')}
        />
      </FieldRow>
      <Stack gap="sm">
        <Checkbox
          label={t('configure.currencies.home')}
          testId="currency-home-checkbox"
          disabled={saving() || wasHome}
          checked={draft().isHomeCurrency}
          error={errorOn('home')}
          onChange={isHome => changed(setHome(draft(), isHome), 'home')}
        />
        <Text variant="bodySmall">
          {wasHome
            ? t('configure.currencies.home-fixed')
            : t('configure.currencies.home-help')}
        </Text>
      </Stack>
      <Show when={props.currency && !draft().isHomeCurrency}>
        <ActiveToggle
          testId="currency-active-toggle"
          disabled={saving()}
          checked={draft().isActive}
          onChange={isActive => setDraft({ ...draft(), isActive })}
          help={t('configure.currencies.inactive-help')}
        />
      </Show>
    </RecordEditDialog>
  );
};
