import { createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { TextField } from '@/ui/elements/inputs/TextField';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { Select } from '@/ui/elements/selectors/Select';
import { Property, PropertyList, Unset } from '@/ui/layout/Detail/PropertyList';
import type { CentralItemPickersResult } from './items.generated';
import { UpdateCentralItem } from './items.generated';
import {
  canSavePackaging,
  changesSomething,
  PACKAGING_FIELDS,
  packagingDraft,
  packagingInput,
  updateItemOutcome,
  VEN_CATEGORIES,
  VEN_LABEL,
  type CentralItem,
  type PackagingDraft,
} from './itemEditor';
import { CardEditActions, createCardError, ItemCard } from './ItemCard';

export type LocationTypeOption =
  CentralItemPickersResult['centralServer']['locationType']['locationTypes']['nodes'][number];

/*
 * The item's Packaging & storage: default pack size, strength, volume per
 * pack, the location type it is kept in, whether it is a vaccine (and its
 * doses), its VEN category and universal code. Edited in place; saved when
 * the user confirms.
 */
export const PackagingCard = (props: {
  storeId: string;
  item: CentralItem;
  locationTypes: LocationTypeOption[];
  editing: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const locationTypeName = () =>
    props.locationTypes.find(
      type => type.id === props.item.restrictedLocationTypeId
    )?.name;

  return (
    <ItemCard
      title={t('configure.items.packaging')}
      testId="item-packaging-card"
      canEdit={props.canEdit}
      onEdit={props.onEdit}
    >
      <Show
        when={props.editing}
        fallback={
          <PropertyList columns={2}>
            <Property
              label={t('label.default-pack-size')}
              testId="item-packaging-pack-size"
            >
              {props.item.defaultPackSize}
            </Property>
            <Property label={t('label.strength')}>
              <Show when={props.item.strength} fallback={<Unset />}>
                {strength => strength()}
              </Show>
            </Property>
            <Property label={t('label.volume-per-pack')}>
              {props.item.volumePerPack}
            </Property>
            <Property label={t('configure.items.restricted-location-type')}>
              <Show
                when={props.item.restrictedLocationTypeId}
                fallback={t('configure.items.unrestricted')}
              >
                {locationTypeName() ?? props.item.restrictedLocationTypeId}
              </Show>
            </Property>
            <Property label={t('label.is-vaccine')}>
              {props.item.isVaccine ? t('common.yes') : t('common.no')}
            </Property>
            <Show when={props.item.isVaccine}>
              <Property label={t('label.doses-per-unit')}>
                {props.item.vaccineDoses}
              </Property>
            </Show>
            <Property label={t('report.ven-category')}>
              {t(VEN_LABEL[props.item.venCategory])}
            </Property>
            <Property label={t('label.universal-code')}>
              <Show when={props.item.universalCode} fallback={<Unset />}>
                {code => code()}
              </Show>
            </Property>
          </PropertyList>
        }
      >
        <PackagingEditor
          storeId={props.storeId}
          item={props.item}
          locationTypes={props.locationTypes}
          onClose={props.onClose}
          onSaved={props.onSaved}
        />
      </Show>
    </ItemCard>
  );
};

const PackagingEditor = (props: {
  storeId: string;
  item: CentralItem;
  locationTypes: LocationTypeOption[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once, when Edit opens this; a refetch behind it changes nothing.
  const [draft, setDraft] = createSignal<PackagingDraft>(
    untrack(() => packagingDraft(props.item))
  );
  const [saving, setSaving] = createSignal(false);
  const errors = createCardError(PACKAGING_FIELDS);
  const update = (patch: Partial<PackagingDraft>) => {
    setDraft({ ...draft(), ...patch });
    errors.touched(Object.keys(patch));
  };

  const save = async () => {
    if (saving() || !canSavePackaging(draft())) return;
    const input = packagingInput(props.item, draft());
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
        <Property label={t('label.default-pack-size')}>
          <NumberField
            label={t('label.default-pack-size')}
            hideLabel
            required
            data-testid="item-pack-size-input"
            errorTestId="item-pack-size-error"
            disabled={saving()}
            decimalLimit={10}
            value={draft().defaultPackSize}
            error={errors.errorOn('defaultPackSize')}
            onChange={defaultPackSize => update({ defaultPackSize })}
          />
        </Property>
        <Property label={t('label.strength')}>
          <TextField
            label={t('label.strength')}
            hideLabel
            width="short"
            data-testid="item-strength-input"
            disabled={saving()}
            value={draft().strength}
            onInput={e => update({ strength: e.currentTarget.value })}
          />
        </Property>
        <Property label={t('label.volume-per-pack')}>
          <NumberField
            label={t('label.volume-per-pack')}
            hideLabel
            data-testid="item-volume-input"
            errorTestId="item-volume-error"
            disabled={saving()}
            decimalLimit={10}
            value={draft().volumePerPack}
            error={errors.errorOn('volumePerPack')}
            onChange={volumePerPack => update({ volumePerPack })}
          />
        </Property>
        <Property label={t('configure.items.restricted-location-type')}>
          <Select
            label={t('configure.items.restricted-location-type')}
            hideLabel
            testId="item-location-type-select"
            disabled={saving()}
            value={draft().restrictedLocationTypeId ?? ''}
            options={[
              { value: '', label: t('configure.items.unrestricted') },
              ...props.locationTypes.map(type => ({
                value: type.id,
                label: type.name,
              })),
            ]}
            error={errors.errorOn('restrictedLocationTypeId')}
            onValueChange={value =>
              update({ restrictedLocationTypeId: value || null })
            }
          />
        </Property>
        <Property label={t('label.is-vaccine')}>
          <Checkbox
            label={t('label.is-vaccine')}
            testId="item-vaccine-checkbox"
            disabled={saving()}
            checked={draft().isVaccine}
            error={errors.errorOn('isVaccine')}
            onChange={isVaccine => update({ isVaccine })}
          />
        </Property>
        <Show when={draft().isVaccine}>
          <Property label={t('label.doses-per-unit')}>
            <NumberField
              label={t('label.doses-per-unit')}
              hideLabel
              data-testid="item-doses-input"
              errorTestId="item-doses-error"
              disabled={saving()}
              value={draft().vaccineDoses}
              error={errors.errorOn('vaccineDoses')}
              onChange={vaccineDoses => update({ vaccineDoses })}
            />
          </Property>
        </Show>
        <Property label={t('report.ven-category')}>
          <Select
            label={t('report.ven-category')}
            hideLabel
            testId="item-ven-select"
            disabled={saving()}
            value={draft().venCategory}
            options={VEN_CATEGORIES.map(ven => ({
              value: ven,
              label: t(VEN_LABEL[ven]),
            }))}
            onValueChange={value =>
              update({
                venCategory:
                  VEN_CATEGORIES.find(ven => ven === value) ?? 'NOT_ASSIGNED',
              })
            }
          />
        </Property>
        <Property label={t('label.universal-code')}>
          <TextField
            label={t('label.universal-code')}
            hideLabel
            width="short"
            data-testid="item-universal-code-input"
            disabled={saving()}
            value={draft().universalCode}
            onInput={e => update({ universalCode: e.currentTarget.value })}
          />
        </Property>
      </PropertyList>
      <CardEditActions
        testId="item-packaging"
        saving={saving()}
        canSave={canSavePackaging(draft())}
        error={errors.errorOn('form')}
        onCancel={props.onClose}
        onSave={() => void save()}
      />
    </>
  );
};
