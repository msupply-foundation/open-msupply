import { createSignal, Show, untrack, type JSX } from 'solid-js';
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
import { EditableCard } from './EditableCard';

/*
 * The store page's legacy store preferences (the 17 of the store_preference
 * row legacy mSupply used to own), in the groups the Configure prototype puts
 * them in (its NOTES.md, "Store settings set in mSupply"): Features, Ordering,
 * Stock & stocktakes, Shipments & returns, Dispensing. Each group is its own
 * panel with its own Edit and Save. Switches are toggles, month counts are
 * number fields; each row says what it does under it.
 *
 * Each panel's rows are written out: no rows rendered from a list.
 */

interface PreferenceCardProps {
  /** The store the admin is signed in to: it authorises the save. */
  storeId: string;
  /** The store whose preferences these are. */
  forStoreId: string;
  preferences: StorePreferences;
  onSaved: (preferences: StorePreferences) => void;
  /** The card's title, where the page it is on gives it a better one than
   *  its group's name. */
  title?: string;
}

/** One panel's edit state: its draft while open, the save, and the message a
 *  rule put beside a field or in the banner. */
const createPreferencesEditor = (props: PreferenceCardProps) => {
  // undefined = viewing; a draft = editing.
  const [draft, setDraft] = createSignal<PreferencesDraft>();
  // The preferences as they were when Edit opened this panel. The save sends
  // what differs from these, not from the latest saved: another panel saved
  // meanwhile must not be undone by this one's stale copy of its fields.
  const [base, setBase] = createSignal<StorePreferences>(
    untrack(() => props.preferences)
  );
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

  /** The value a row shows: the draft's while editing, else the saved one. */
  const value = <K extends PreferenceField>(key: K): PreferencesDraft[K] =>
    (draft() ?? props.preferences)[key];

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

  const save = async () => {
    const current = draft();
    if (saving() || !current) return;
    setSaving(true);
    setError(undefined);
    const result = await graphqlFetch(UpdateCentralStorePreferences, {
      storeId: props.storeId,
      input: preferencesInput(props.forStoreId, base(), current),
    });
    setSaving(false);
    const saved = savedPreferences(result);
    if (saved) props.onSaved(saved);
    show(preferencesOutcome(result));
  };

  return {
    editing: () => draft() !== undefined,
    saving,
    value,
    update,
    errorOn,
    canSave: () => {
      const current = draft();
      return !!current && preferencesChanged(base(), current);
    },
    edit: () => {
      setError(undefined);
      setBase(props.preferences);
      setDraft(draftFromPreferences(props.preferences));
    },
    cancel: () => {
      setError(undefined);
      setDraft(undefined);
    },
    save: () => void save(),
  };
};

type PreferencesEditor = ReturnType<typeof createPreferencesEditor>;

/** A group's panel: EditableCard wired to its editor, around its rows. */
const PreferencePanel = (props: {
  title: string;
  testId: string;
  editor: PreferencesEditor;
  children: JSX.Element;
}) => (
  <EditableCard
    title={props.title}
    testId={props.testId}
    editing={props.editor.editing()}
    saving={props.editor.saving()}
    canSave={props.editor.canSave()}
    error={props.editor.errorOn('form')}
    onEdit={props.editor.edit}
    onCancel={props.editor.cancel}
    onSave={props.editor.save}
  >
    <PropertyList editing={props.editor.editing()}>
      {props.children}
    </PropertyList>
  </EditableCard>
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
  const editor = createPreferencesEditor(props);
  return (
    <PreferencePanel
      title={props.title ?? t('configure.store-records.group.features')}
      testId="store-features-card"
      editor={editor}
    >
      <ToggleRow
        label={t('configure.store-records.pref.programs')}
        help={t('configure.store-records.pref.programs-help')}
        testId="store-pref-programs"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('omProgramModule')}
        onChange={omProgramModule => editor.update({ omProgramModule })}
      />
      <ToggleRow
        label={t('configure.store-records.pref.vaccines')}
        help={t('configure.store-records.pref.vaccines-help')}
        testId="store-pref-vaccines"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('vaccineModule')}
        onChange={vaccineModule => editor.update({ vaccineModule })}
      />
    </PreferencePanel>
  );
};

export const OrderingCard = (props: PreferenceCardProps) => {
  const editor = createPreferencesEditor(props);
  return (
    <PreferencePanel
      title={props.title ?? t('title.ordering')}
      testId="store-ordering-card"
      editor={editor}
    >
      <ToggleRow
        label={t('configure.store-records.pref.authorise-internal-orders')}
        help={t('configure.store-records.pref.authorise-internal-orders-help')}
        testId="store-pref-authorise-internal-orders"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('requestRequisitionRequiresAuthorisation')}
        onChange={requestRequisitionRequiresAuthorisation =>
          editor.update({ requestRequisitionRequiresAuthorisation })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.authorise-requisitions')}
        help={t('configure.store-records.pref.authorise-requisitions-help')}
        testId="store-pref-authorise-requisitions"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('responseRequisitionRequiresAuthorisation')}
        onChange={responseRequisitionRequiresAuthorisation =>
          editor.update({ responseRequisitionRequiresAuthorisation })
        }
      />
      <MonthsRow
        label={t('configure.store-records.pref.look-back')}
        help={t('configure.store-records.pref.look-back-help')}
        testId="store-pref-look-back"
        editing={editor.editing()}
        disabled={editor.saving()}
        min={1}
        value={editor.value('monthlyConsumptionLookBackPeriod')}
        error={editor.errorOn('monthlyConsumptionLookBackPeriod')}
        onChange={monthlyConsumptionLookBackPeriod =>
          editor.update({ monthlyConsumptionLookBackPeriod })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.customers-stock')}
        help={t('configure.store-records.pref.customers-stock-help')}
        testId="store-pref-customers-stock"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value(
          'useConsumptionAndStockFromCustomersForInternalOrders'
        )}
        onChange={useConsumptionAndStockFromCustomersForInternalOrders =>
          editor.update({
            useConsumptionAndStockFromCustomersForInternalOrders,
          })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.extra-requisition-fields')}
        help={t('configure.store-records.pref.extra-requisition-fields-help')}
        testId="store-pref-extra-requisition-fields"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('extraFieldsInRequisition')}
        onChange={extraFieldsInRequisition =>
          editor.update({ extraFieldsInRequisition })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.keep-zero-lines')}
        help={t('configure.store-records.pref.keep-zero-lines-help')}
        testId="store-pref-keep-zero-lines"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value(
          'keepRequisitionLinesWithZeroRequestedQuantityOnFinalised'
        )}
        onChange={keepRequisitionLinesWithZeroRequestedQuantityOnFinalised =>
          editor.update({
            keepRequisitionLinesWithZeroRequestedQuantityOnFinalised,
          })
        }
      />
      <MonthsRow
        label={t('configure.store-records.pref.lead-time')}
        help={t('configure.store-records.pref.lead-time-help')}
        testId="store-pref-lead-time"
        editing={editor.editing()}
        disabled={editor.saving()}
        min={0}
        value={editor.value('monthsLeadTime')}
        error={editor.errorOn('monthsLeadTime')}
        onChange={monthsLeadTime => editor.update({ monthsLeadTime })}
      />
      <MonthsRow
        label={t('configure.store-records.pref.min-months')}
        help={t('configure.store-records.pref.min-months-help')}
        testId="store-pref-min-months"
        editing={editor.editing()}
        disabled={editor.saving()}
        min={0}
        value={editor.value('monthsUnderstock')}
        error={editor.errorOn('monthsUnderstock')}
        onChange={monthsUnderstock => editor.update({ monthsUnderstock })}
      />
      <MonthsRow
        label={t('configure.store-records.pref.max-months')}
        help={t('configure.store-records.pref.max-months-help')}
        testId="store-pref-max-months"
        editing={editor.editing()}
        disabled={editor.saving()}
        min={0}
        value={editor.value('monthsOverstock')}
        error={editor.errorOn('monthsOverstock')}
        onChange={monthsOverstock => editor.update({ monthsOverstock })}
      />
    </PreferencePanel>
  );
};

export const StockCard = (props: PreferenceCardProps) => {
  const editor = createPreferencesEditor(props);
  return (
    <PreferencePanel
      title={props.title ?? t('configure.store-records.group.stock')}
      testId="store-stock-card"
      editor={editor}
    >
      <MonthsRow
        label={t('configure.store-records.pref.months-items-expire')}
        help={t('configure.store-records.pref.months-items-expire-help')}
        testId="store-pref-months-items-expire"
        editing={editor.editing()}
        disabled={editor.saving()}
        min={0}
        value={editor.value('monthsItemsExpire')}
        error={editor.errorOn('monthsItemsExpire')}
        onChange={monthsItemsExpire => editor.update({ monthsItemsExpire })}
      />
      <MonthsRow
        label={t('configure.store-records.pref.stocktake-frequency')}
        help={t('configure.store-records.pref.stocktake-frequency-help')}
        testId="store-pref-stocktake-frequency"
        editing={editor.editing()}
        disabled={editor.saving()}
        min={0}
        value={editor.value('stocktakeFrequency')}
        error={editor.errorOn('stocktakeFrequency')}
        onChange={stocktakeFrequency => editor.update({ stocktakeFrequency })}
      />
      <ToggleRow
        label={t('configure.store-records.pref.pack-to-one')}
        help={t('configure.store-records.pref.pack-to-one-help')}
        testId="store-pref-pack-to-one"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('packToOne')}
        onChange={packToOne => editor.update({ packToOne })}
      />
    </PreferencePanel>
  );
};

export const ShipmentsCard = (props: PreferenceCardProps) => {
  const editor = createPreferencesEditor(props);
  return (
    <PreferencePanel
      title={props.title ?? t('configure.store-records.group.shipments')}
      testId="store-shipments-card"
      editor={editor}
    >
      <ToggleRow
        label={t('configure.store-records.pref.foreign-currency')}
        help={t('configure.store-records.pref.foreign-currency-help')}
        testId="store-pref-foreign-currency"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('issueInForeignCurrency')}
        onChange={issueInForeignCurrency =>
          editor.update({ issueInForeignCurrency })
        }
      />
      <ToggleRow
        label={t('configure.store-records.pref.link-internal-orders')}
        help={t('configure.store-records.pref.link-internal-orders-help')}
        testId="store-pref-link-internal-orders"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('manuallyLinkInternalOrderToInboundShipment')}
        onChange={manuallyLinkInternalOrderToInboundShipment =>
          editor.update({ manuallyLinkInternalOrderToInboundShipment })
        }
      />
    </PreferencePanel>
  );
};

export const DispensingCard = (props: PreferenceCardProps) => {
  const editor = createPreferencesEditor(props);
  return (
    <PreferencePanel
      title={props.title ?? t('dispensing')}
      testId="store-dispensing-card"
      editor={editor}
    >
      <ToggleRow
        label={t('configure.store-records.pref.edit-prescribed-quantity')}
        help={t('configure.store-records.pref.edit-prescribed-quantity-help')}
        testId="store-pref-edit-prescribed-quantity"
        editing={editor.editing()}
        disabled={editor.saving()}
        value={editor.value('editPrescribedQuantityOnPrescription')}
        onChange={editPrescribedQuantityOnPrescription =>
          editor.update({ editPrescribedQuantityOnPrescription })
        }
      />
    </PreferencePanel>
  );
};
