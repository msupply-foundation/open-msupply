import { createSignal, Show, type JSX } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { ToggleSwitch } from '@/ui/elements/inputs/ToggleSwitch';
import { Text } from '@/ui/elements/typography/Text';
import { Property, PropertyList } from '@/ui/layout/Detail/PropertyList';
import type { SaveOutcome } from '../shared/saveOutcome';
import { UpdateCentralStorePreferences } from './storeRecords.generated';
import {
  draftFromPreferences,
  preferencesChanged,
  preferencesInput,
  preferencesOutcome,
  savedPreferences,
  type PreferenceField,
  type PreferencesDraft,
  type StorePreferences,
} from './preferencesEditor';
import { StoreSectionCard } from '../store-pages/StoreSectionCard';
import type { SectionEditor } from '../store-pages/pageEdit';

/*
 * The store page's legacy store preferences (the 17 of the store_preference
 * row legacy mSupply used to own), in the groups the Configure prototype puts
 * them in (its NOTES.md, "Store settings set in mSupply"): Features, Ordering,
 * Stock & stocktakes, Shipments & returns, Dispensing. Each group is its own
 * section of its page, opened and saved by the page's Edit and Save.
 * Switches are toggles, month counts are number fields; each row says what
 * it does under it.
 *
 * Each panel's rows are written out: no rows rendered from a list.
 */

/** One store's legacy preferences, edited by its page's Edit, Save and
 *  Cancel: the draft while open, the save, and the message a rule put beside
 *  a field or in a section's banner. */
export const createPreferencesEditor = (props: {
  /** The store the admin is signed in to: it authorises the save. */
  storeId: string;
  /** The store whose preferences these are. */
  forStoreId: string;
  /** The saved preferences; undefined until read. */
  preferences: () => StorePreferences | undefined;
  /** The saved preferences are still being read. */
  loading: () => boolean;
  onSaved: (preferences: StorePreferences) => void;
}) => {
  // undefined = viewing; a draft = editing.
  const [draft, setDraft] = createSignal<PreferencesDraft>();
  // The preferences as they were when the page opened. The save sends what
  // differs from these, not from the latest saved.
  const [base, setBase] = createSignal<StorePreferences>();
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: PreferenceField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: PreferenceField | 'form') =>
    error()?.field === field ? error()?.message : undefined;

  const update = (patch: Partial<PreferencesDraft>) => {
    const current = draft();
    if (!current) return;
    setDraft({ ...current, ...patch });
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<PreferenceField>) => {
    switch (outcome.kind) {
      case 'saved':
        setDraft(undefined);
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.store-records.preferences-save-error')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const changed = () => {
    const current = draft();
    const from = base();
    return !!current && !!from && preferencesChanged(from, current);
  };

  const save = async (): Promise<boolean> => {
    const current = draft();
    const from = base();
    if (saving() || !current || !from) return false;
    setSaving(true);
    setError(undefined);
    const result = await graphqlFetch(UpdateCentralStorePreferences, {
      storeId: props.storeId,
      input: preferencesInput(props.forStoreId, from, current),
    });
    setSaving(false);
    const saved = savedPreferences(result);
    if (saved) props.onSaved(saved);
    const outcome = preferencesOutcome(result);
    show(outcome);
    return outcome.kind === 'saved';
  };

  const section: SectionEditor = {
    open: () => {
      const saved = props.preferences();
      if (!saved) return;
      setError(undefined);
      setBase(saved);
      setDraft(draftFromPreferences(saved));
    },
    close: () => {
      setError(undefined);
      setDraft(undefined);
    },
    changed,
    valid: () => true,
    save,
    loading: () => props.loading(),
    editable: () => props.preferences() !== undefined,
  };

  return {
    draft,
    editing: () => draft() !== undefined,
    saving,
    update,
    errorOn,
    section,
  };
};

export type PreferencesEditor = ReturnType<typeof createPreferencesEditor>;

interface PreferenceCardProps {
  /** The store's saved preferences, as its page read them. */
  preferences: StorePreferences;
  editor: PreferencesEditor;
  /** The card's title, where the page it is on gives it a better one than
   *  its group's name. */
  title?: string;
}

/** The value a row shows: the draft's while editing, else the saved one. */
const valueOf = <K extends PreferenceField>(
  props: PreferenceCardProps,
  key: K
): PreferencesDraft[K] => (props.editor.draft() ?? props.preferences)[key];

/** A group's panel: a page section around its rows. */
const PreferencePanel = (props: {
  title: string;
  testId: string;
  editor: PreferencesEditor;
  children: JSX.Element;
}) => (
  <StoreSectionCard
    title={props.title}
    testId={props.testId}
    error={props.editor.errorOn('form')}
  >
    <PropertyList editing={props.editor.editing()}>
      {props.children}
    </PropertyList>
  </StoreSectionCard>
);

/** An on/off preference: On or Off, or a switch while editing. */
const ToggleRow = (props: {
  label: string;
  help: string;
  testId: string;
  editing: boolean;
  disabled: boolean;
  value: boolean;
  onChange: (value: boolean) => void;
}) => (
  <Property label={props.label} testId={`${props.testId}-row`}>
    <Show
      when={props.editing}
      fallback={<span>{props.value ? t('label.on') : t('label.off')}</span>}
    >
      <ToggleSwitch
        label={props.label}
        hideLabel
        testId={props.testId}
        disabled={props.disabled}
        checked={props.value}
        onChange={checked => props.onChange(checked)}
      />
    </Show>
    <Text variant="bodySmall">{props.help}</Text>
  </Property>
);

/** A count of months: the figure, or a number field while editing. */
const MonthsRow = (props: {
  label: string;
  help: string;
  testId: string;
  editing: boolean;
  disabled: boolean;
  value: number;
  /** The least it can be: 0 for a month count, 1 for the look-back. */
  min: number;
  error: string | undefined;
  onChange: (value: number) => void;
}) => (
  <Property label={props.label} testId={`${props.testId}-row`}>
    <Show
      when={props.editing}
      fallback={<span>{`${props.value} ${t('label.months')}`}</span>}
    >
      <NumberField
        label={props.label}
        hideLabel
        width="compact"
        data-testid={props.testId}
        errorTestId={`${props.testId}-error`}
        disabled={props.disabled}
        min={props.min}
        decimalLimit={2}
        emptyValue={props.min}
        endAdornment={t('label.months')}
        value={props.value}
        error={props.error}
        onChange={value => props.onChange(value ?? props.min)}
      />
    </Show>
    <Text variant="bodySmall">{props.help}</Text>
  </Property>
);

export const FeaturesCard = (props: PreferenceCardProps) => {
  return (
    <PreferencePanel
      title={props.title ?? t('configure.store-records.group.features')}
      testId="store-features-card"
      editor={props.editor}
    >
      <ToggleRow
        label={t('configure.store-records.pref.programs')}
        help={t('configure.store-records.pref.programs-help')}
        testId="store-pref-programs"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'omProgramModule')}
        onChange={omProgramModule => props.editor.update({ omProgramModule })}
      />
      <ToggleRow
        label={t('configure.store-records.pref.vaccines')}
        help={t('configure.store-records.pref.vaccines-help')}
        testId="store-pref-vaccines"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'vaccineModule')}
        onChange={vaccineModule => props.editor.update({ vaccineModule })}
      />
    </PreferencePanel>
  );
};

export const OrderingCard = (props: PreferenceCardProps) => {
  return (
    <PreferencePanel
      title={props.title ?? t('title.ordering')}
      testId="store-ordering-card"
      editor={props.editor}
    >
      <ToggleRow
        label={t('configure.store-records.pref.authorise-internal-orders')}
        help={t('configure.store-records.pref.authorise-internal-orders-help')}
        testId="store-pref-authorise-internal-orders"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'requestRequisitionRequiresAuthorisation')}
        onChange={requestRequisitionRequiresAuthorisation =>
          props.editor.update({ requestRequisitionRequiresAuthorisation })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.authorise-requisitions')}
        help={t('configure.store-records.pref.authorise-requisitions-help')}
        testId="store-pref-authorise-requisitions"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'responseRequisitionRequiresAuthorisation')}
        onChange={responseRequisitionRequiresAuthorisation =>
          props.editor.update({ responseRequisitionRequiresAuthorisation })
        }
      />
      <MonthsRow
        label={t('configure.store-records.pref.look-back')}
        help={t('configure.store-records.pref.look-back-help')}
        testId="store-pref-look-back"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        min={1}
        value={valueOf(props, 'monthlyConsumptionLookBackPeriod')}
        error={props.editor.errorOn('monthlyConsumptionLookBackPeriod')}
        onChange={monthlyConsumptionLookBackPeriod =>
          props.editor.update({ monthlyConsumptionLookBackPeriod })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.customers-stock')}
        help={t('configure.store-records.pref.customers-stock-help')}
        testId="store-pref-customers-stock"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(
          props,
          'useConsumptionAndStockFromCustomersForInternalOrders'
        )}
        onChange={useConsumptionAndStockFromCustomersForInternalOrders =>
          props.editor.update({
            useConsumptionAndStockFromCustomersForInternalOrders,
          })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.extra-requisition-fields')}
        help={t('configure.store-records.pref.extra-requisition-fields-help')}
        testId="store-pref-extra-requisition-fields"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'extraFieldsInRequisition')}
        onChange={extraFieldsInRequisition =>
          props.editor.update({ extraFieldsInRequisition })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.keep-zero-lines')}
        help={t('configure.store-records.pref.keep-zero-lines-help')}
        testId="store-pref-keep-zero-lines"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(
          props,
          'keepRequisitionLinesWithZeroRequestedQuantityOnFinalised'
        )}
        onChange={keepRequisitionLinesWithZeroRequestedQuantityOnFinalised =>
          props.editor.update({
            keepRequisitionLinesWithZeroRequestedQuantityOnFinalised,
          })
        }
      />
      <MonthsRow
        label={t('configure.store-records.pref.lead-time')}
        help={t('configure.store-records.pref.lead-time-help')}
        testId="store-pref-lead-time"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        min={0}
        value={valueOf(props, 'monthsLeadTime')}
        error={props.editor.errorOn('monthsLeadTime')}
        onChange={monthsLeadTime => props.editor.update({ monthsLeadTime })}
      />
      <MonthsRow
        label={t('configure.store-records.pref.min-months')}
        help={t('configure.store-records.pref.min-months-help')}
        testId="store-pref-min-months"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        min={0}
        value={valueOf(props, 'monthsUnderstock')}
        error={props.editor.errorOn('monthsUnderstock')}
        onChange={monthsUnderstock => props.editor.update({ monthsUnderstock })}
      />
      <MonthsRow
        label={t('configure.store-records.pref.max-months')}
        help={t('configure.store-records.pref.max-months-help')}
        testId="store-pref-max-months"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        min={0}
        value={valueOf(props, 'monthsOverstock')}
        error={props.editor.errorOn('monthsOverstock')}
        onChange={monthsOverstock => props.editor.update({ monthsOverstock })}
      />
    </PreferencePanel>
  );
};

export const StockCard = (props: PreferenceCardProps) => {
  return (
    <PreferencePanel
      title={props.title ?? t('configure.store-records.group.stock')}
      testId="store-stock-card"
      editor={props.editor}
    >
      <MonthsRow
        label={t('configure.store-records.pref.months-items-expire')}
        help={t('configure.store-records.pref.months-items-expire-help')}
        testId="store-pref-months-items-expire"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        min={0}
        value={valueOf(props, 'monthsItemsExpire')}
        error={props.editor.errorOn('monthsItemsExpire')}
        onChange={monthsItemsExpire =>
          props.editor.update({ monthsItemsExpire })
        }
      />
      <MonthsRow
        label={t('configure.store-records.pref.stocktake-frequency')}
        help={t('configure.store-records.pref.stocktake-frequency-help')}
        testId="store-pref-stocktake-frequency"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        min={0}
        value={valueOf(props, 'stocktakeFrequency')}
        error={props.editor.errorOn('stocktakeFrequency')}
        onChange={stocktakeFrequency =>
          props.editor.update({ stocktakeFrequency })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.pack-to-one')}
        help={t('configure.store-records.pref.pack-to-one-help')}
        testId="store-pref-pack-to-one"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'packToOne')}
        onChange={packToOne => props.editor.update({ packToOne })}
      />
    </PreferencePanel>
  );
};

export const ShipmentsCard = (props: PreferenceCardProps) => {
  return (
    <PreferencePanel
      title={props.title ?? t('configure.store-records.group.shipments')}
      testId="store-shipments-card"
      editor={props.editor}
    >
      <ToggleRow
        label={t('configure.store-records.pref.foreign-currency')}
        help={t('configure.store-records.pref.foreign-currency-help')}
        testId="store-pref-foreign-currency"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'issueInForeignCurrency')}
        onChange={issueInForeignCurrency =>
          props.editor.update({ issueInForeignCurrency })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.link-internal-orders')}
        help={t('configure.store-records.pref.link-internal-orders-help')}
        testId="store-pref-link-internal-orders"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'manuallyLinkInternalOrderToInboundShipment')}
        onChange={manuallyLinkInternalOrderToInboundShipment =>
          props.editor.update({ manuallyLinkInternalOrderToInboundShipment })
        }
      />
    </PreferencePanel>
  );
};

export const DispensingCard = (props: PreferenceCardProps) => {
  return (
    <PreferencePanel
      title={props.title ?? t('dispensing')}
      testId="store-dispensing-card"
      editor={props.editor}
    >
      <ToggleRow
        label={t('configure.store-records.pref.edit-prescribed-quantity')}
        help={t('configure.store-records.pref.edit-prescribed-quantity-help')}
        testId="store-pref-edit-prescribed-quantity"
        editing={props.editor.editing()}
        disabled={props.editor.saving()}
        value={valueOf(props, 'editPrescribedQuantityOnPrescription')}
        onChange={editPrescribedQuantityOnPrescription =>
          props.editor.update({ editPrescribedQuantityOnPrescription })
        }
      />
    </PreferencePanel>
  );
};
