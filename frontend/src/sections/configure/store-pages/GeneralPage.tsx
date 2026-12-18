import { createResource, For, Show, type Component } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { capabilityPasses } from '@/nav/navGates';
import {
  CentralStore,
  CentralStores,
} from '../store-records/storeRecords.generated';
import { GeneralCard } from '../store-records/GeneralCard';
import { StorePageFrame, type ConfiguredStore } from './StorePageFrame';
import { StorePropertiesCard } from './StorePropertiesCard';
import {
  createStorePreferences,
  StorePreferencesCard,
} from './StorePreferencesCard';
import { GENERAL_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › General (#3326): the store itself (name, code, site,
 * mode, supplying store, disabled; independent central only), its
 * properties, and how it looks.
 */
const GeneralPage: Component = () => (
  <StorePageFrame title={t('label.general')}>
    {store => {
      const preferences = createStorePreferences(store);
      return (
        <>
          <Show when={capabilityPasses('standaloneCentralData')}>
            <StoreRecordCard store={store} />
          </Show>
          <StorePropertiesCard store={store} />
          <For each={GENERAL_PREFERENCE_CARDS}>
            {layout => (
              <StorePreferencesCard
                store={store}
                layout={layout}
                resource={preferences}
              />
            )}
          </For>
        </>
      );
    }}
  </StorePageFrame>
);

/** The store's own record, as Stores keeps it: read and saved through the
 *  independent central's store API. */
const StoreRecordCard = (props: { store: ConfiguredStore }) => {
  const [recordData, { mutate }] = createResource(
    () => ({ storeId: props.store.signedInStoreId, id: props.store.id }),
    async variables => {
      const result = await graphqlFetch(CentralStore, variables);
      return result.kind === 'success'
        ? result.data.centralServer.store.store
        : undefined;
    }
  );
  // Every store, for the supplying-store picker.
  const [storesData] = createResource(
    () => props.store.signedInStoreId,
    async storeId => {
      const result = await graphqlFetch(CentralStores, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores.nodes
        : undefined;
    }
  );
  return (
    <Show when={gated(recordData) ?? undefined}>
      {record => (
        <GeneralCard
          storeId={props.store.signedInStoreId}
          store={record()}
          stores={gated(storesData) ?? []}
          onSaved={saved => mutate(saved)}
        />
      )}
    </Show>
  );
};

export default GeneralPage;
