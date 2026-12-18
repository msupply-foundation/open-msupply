import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Select } from '@/ui/elements/selectors/Select';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { Property, PropertyList, Unset } from '@/ui/layout/Detail/PropertyList';
import { ActiveToggle, activeLabel } from '../shared/ActiveStatus';
import { UpdateCentralItem } from './items.generated';
import {
  canSaveDetails,
  changesSomething,
  DETAILS_FIELDS,
  detailsDraft,
  detailsInput,
  ITEM_TYPE_LABEL,
  unitOptions,
  updateItemOutcome,
  type CentralItem,
  type DetailsDraft,
  type UnitOption,
} from './itemEditor';
import { CardEditActions, createCardError, ItemCard } from './ItemCard';

/*
 * The item's Details: code, name, unit, type (fixed once added) and whether
 * it is active. Edited in place; saved when the user confirms.
 */
export const DetailsCard = (props: {
  storeId: string;
  item: CentralItem;
  units: UnitOption[];
  editing: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSaved: () => void;
}) => (
  <ItemCard
    title={t('label.details')}
    testId="item-details-card"
    canEdit={props.canEdit}
    onEdit={props.onEdit}
  >
    <Show
      when={props.editing}
      fallback={
        <PropertyList columns={2}>
          <Property label={t('label.code')} testId="item-details-code">
            {props.item.code}
          </Property>
          <Property label={t('label.name')} testId="item-details-name">
            {props.item.name}
          </Property>
          <Property label={t('label.unit')} testId="item-details-unit">
            <Show when={props.item.unit} fallback={<Unset />}>
              {unit => unit().name}
            </Show>
          </Property>
          <Property label={t('label.type')} testId="item-details-type">
            {t(ITEM_TYPE_LABEL[props.item.type])}
          </Property>
          <Property label={t('label.status')} testId="item-details-status">
            {activeLabel(props.item.isActive)}
          </Property>
        </PropertyList>
      }
    >
      <DetailsEditor
        storeId={props.storeId}
        item={props.item}
        units={props.units}
        onClose={props.onClose}
        onSaved={props.onSaved}
      />
    </Show>
  </ItemCard>
);

const DetailsEditor = (props: {
  storeId: string;
  item: CentralItem;
  units: UnitOption[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once, when Edit opens this; a refetch behind it changes nothing.
  const [draft, setDraft] = createSignal<DetailsDraft>(
    untrack(() => detailsDraft(props.item))
  );
  const [saving, setSaving] = createSignal(false);
  const errors = createCardError(DETAILS_FIELDS);
  const update = (patch: Partial<DetailsDraft>) => {
    setDraft({ ...draft(), ...patch });
    errors.touched(Object.keys(patch));
  };

  const save = async () => {
    if (saving() || !canSaveDetails(draft())) return;
    const input = detailsInput(props.item, draft());
    if (!changesSomething(input)) {
      props.onClose();
      return;
    }
    setSaving(true);
    errors.clear();
    const outcome = updateItemOutcome(
      await graphqlFetch(UpdateCentralItem, { storeId: props.storeId, input })
    );
    setSaving(false);
    if (errors.show(outcome)) props.onSaved();
  };

  return (
    <>
      <PropertyList editing>
        <Property label={t('label.code')}>
          <TextField
            label={t('label.code')}
            hideLabel
            required
            width="short"
            data-testid="item-code-input"
            errorTestId="item-code-error"
            disabled={saving()}
            value={draft().code}
            error={errors.errorOn('code')}
            onInput={e => update({ code: e.currentTarget.value })}
          />
        </Property>
        <Property label={t('label.name')}>
          <TextField
            label={t('label.name')}
            hideLabel
            required
            width="full"
            data-testid="item-name-input"
            errorTestId="item-name-error"
            disabled={saving()}
            value={draft().name}
            error={errors.errorOn('name')}
            onInput={e => update({ name: e.currentTarget.value })}
          />
        </Property>
        <Property label={t('label.unit')}>
          <Select
            label={t('label.unit')}
            hideLabel
            testId="item-unit-select"
            disabled={saving()}
            value={draft().unitId ?? ''}
            options={[
              { value: '', label: t('configure.items.no-unit') },
              ...unitOptions(props.units, props.item.unitId).map(unit => ({
                value: unit.id,
                label: unit.name,
              })),
            ]}
            error={errors.errorOn('unitId')}
            onValueChange={value => update({ unitId: value || null })}
          />
        </Property>
        <Property label={t('label.type')}>
          <Stack gap="sm">
            <span>{t(ITEM_TYPE_LABEL[props.item.type])}</span>
            <Text variant="bodySmall">{t('configure.items.type-fixed')}</Text>
          </Stack>
        </Property>
        <Property label={t('label.status')}>
          <ActiveToggle
            testId="item-active-toggle"
            disabled={saving()}
            checked={draft().isActive}
            onChange={isActive => update({ isActive })}
            help={t('configure.items.inactive-help')}
          />
          <Show when={errors.errorOn('isActive')}>
            {message => (
              <Alert
                severity="error"
                appearance="line"
                testId="item-active-error"
              >
                {message()}
              </Alert>
            )}
          </Show>
        </Property>
      </PropertyList>
      <CardEditActions
        testId="item-details"
        saving={saving()}
        canSave={canSaveDetails(draft())}
        error={errors.errorOn('form')}
        onCancel={props.onClose}
        onSave={() => void save()}
      />
    </>
  );
};
