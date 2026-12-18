import { createMemo, createResource, createSignal, For, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { isCentralServer, isCentralStandalone } from '@/api/serverInfo';
import { t } from '@/intl';
import { hasPermission } from '@/store/storeContext';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { Property, PropertyList, Unset } from '@/ui/layout/Detail/PropertyList';
import { NameProperties } from '@/sections/settings/configuration/nameProperties.generated';
import {
  StoreFacility,
  UpdateNameProperties,
} from '@/sections/settings/store-editor/storeEditor.generated';
import { StoreGpsBlock } from '@/sections/settings/store-editor/StoreGpsBlock';
import { StorePropertyField } from '@/sections/settings/store-editor/StorePropertyField';
import {
  canEditAnything,
  coordinate,
  isDefinitionEditable,
  LATITUDE_KEY,
  LONGITUDE_KEY,
  parseProperties,
  propertyFields,
  serialiseProperties,
  setProperty,
  type PropertyDraft,
} from '@/sections/settings/store-editor/storeEditorLogic';
import { EditableCard } from '../store-records/EditableCard';
import type { ConfiguredStore } from './StorePageFrame';
import { propertyDisplayValue, shownPropertyFields } from './storePages';

/*
 * Store › General › Properties (#3326): the store's facility properties —
 * GPS location and the properties Configuration set up (facility type,
 * supply level, the GAPS properties…) — as rows on the store's General page,
 * where the prototype puts them, in place of the facility register's editor.
 * The same reads and the same save as the store editor's Properties tab: the
 * whole properties document is sent, so the properties not shown here
 * (population-based forecasting on an independent central) keep their values.
 */
export const StorePropertiesCard = (props: { store: ConfiguredStore }) => {
  const [facilityData, { mutate: setFacility }] = createResource(
    () => ({
      storeId: props.store.signedInStoreId,
      nameId: props.store.nameId,
    }),
    async ({ storeId, nameId }) => {
      const result = await graphqlFetch(StoreFacility, { storeId, nameId });
      return result.kind === 'success'
        ? result.data.names.nodes.find(node => node.id === nameId)
        : undefined;
    }
  );
  const saved = createMemo(() =>
    parseProperties(gated(facilityData)?.properties)
  );

  const [definitionsData] = createResource(async () => {
    const result = await graphqlFetch(NameProperties, {});
    return result.kind === 'success' ? result.data.nameProperties.nodes : [];
  });
  const definitions = () => gated(definitionsData) ?? [];
  const fields = () =>
    shownPropertyFields(
      propertyFields(definitions()),
      isCentralServer() && isCentralStandalone()
    );

  const session = () => ({
    canMutate: hasPermission('NAME_PROPERTIES_MUTATE'),
    isCentralServer: isCentralServer(),
  });

  // undefined = viewing; a draft = editing.
  const [draft, setDraft] = createSignal<PropertyDraft>();
  const [saving, setSaving] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const values = () => draft() ?? saved();
  const stage = (
    key: string,
    value: string | number | boolean | null | undefined
  ) => setDraft(current => current && setProperty(current, key, value));

  const save = async () => {
    const current = draft();
    if (saving() || !current) return;
    setSaving(true);
    setFailed(false);
    const result = await graphqlFetch(
      UpdateNameProperties,
      {
        storeId: props.store.signedInStoreId,
        id: props.store.nameId,
        properties: serialiseProperties(current),
      },
      { returnGraphqlErrors: true }
    );
    setSaving(false);
    if (
      result.kind === 'success' &&
      result.data.updateNameProperties.__typename === 'NameNode'
    ) {
      const node = result.data.updateNameProperties;
      setFacility(facility =>
        facility ? { ...facility, properties: node.properties } : facility
      );
      setDraft(undefined);
    } else {
      setFailed(true);
    }
  };

  const shownValue = (key: string) => {
    const value = values()[key];
    if (typeof value === 'boolean')
      return value ? t('label.on') : t('label.off');
    return propertyDisplayValue(value);
  };

  return (
    <EditableCard
      title={t('label.properties')}
      testId="store-properties-card"
      editing={draft() !== undefined}
      saving={saving()}
      canSave={draft() !== undefined}
      canEdit={
        gated(facilityData) !== undefined &&
        canEditAnything(definitions(), session())
      }
      error={failed() ? t('error.problem-saving') : undefined}
      onEdit={() => {
        setFailed(false);
        setDraft(saved());
      }}
      onCancel={() => {
        setFailed(false);
        setDraft(undefined);
      }}
      onSave={() => void save()}
    >
      <StoreGpsBlock
        latitude={coordinate(values(), LATITUDE_KEY)}
        longitude={coordinate(values(), LONGITUDE_KEY)}
        disabled={draft() === undefined || saving()}
        onCapture={(latitude, longitude) => {
          stage(LATITUDE_KEY, latitude);
          stage(LONGITUDE_KEY, longitude);
        }}
      >
        <Text variant="subtitle">{t('configure.store.gps-location')}</Text>
      </StoreGpsBlock>
      <Show
        when={fields().length > 0}
        fallback={
          <Show when={!definitionsData.loading}>
            <Text>{t('messages.no-properties')}</Text>
          </Show>
        }
      >
        <Show
          when={draft() !== undefined}
          fallback={
            <PropertyList>
              <For each={fields()}>
                {definition => (
                  <Property
                    label={definition.property.name}
                    testId={`store-property-value-${definition.property.key}`}
                  >
                    <Show
                      when={shownValue(definition.property.key)}
                      fallback={<Unset />}
                    >
                      {value => <span dir="auto">{value()}</span>}
                    </Show>
                  </Property>
                )}
              </For>
            </PropertyList>
          }
        >
          <Stack>
            <For each={fields()}>
              {definition => (
                <StorePropertyField
                  definition={definition}
                  value={values()[definition.property.key]}
                  disabled={
                    saving() || !isDefinitionEditable(definition, session())
                  }
                  onChange={value => stage(definition.property.key, value)}
                />
              )}
            </For>
          </Stack>
        </Show>
      </Show>
    </EditableCard>
  );
};
