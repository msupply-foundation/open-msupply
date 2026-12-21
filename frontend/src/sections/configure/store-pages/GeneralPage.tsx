import { createResource, For, Show, type Component } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { capabilityPasses } from '@/nav/navGates';
import {
  CentralStore,
  CentralStores,
} from '../store-records/storeRecords.generated';
import { createGeneralEditor, GeneralCard } from '../store-records/GeneralCard';
import { StorePageFrame, type ConfiguredStore } from './StorePageFrame';
import {
  createStorePropertiesEditor,
  StorePropertiesCard,
} from './StorePropertiesCard';
import {
  createStorePreferences,
  createStorePreferencesEditor,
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
    {(store, edit, renamed) => {
      const record = createStoreRecord(store, renamed);
      const properties = createStorePropertiesEditor(store);
      const preferences = createStorePreferences(store);
      const editor = createStorePreferencesEditor(store, preferences);
      edit.setSections([
        record.editor.section,
        properties.section,
        editor.section,
      ]);
      return (
        <>
          <Show when={record.store()}>
            {saved => (
              <GeneralCard
                storeId={store.signedInStoreId}
                store={saved()}
                stores={record.stores()}
                editor={record.editor}
              />
            )}
          </Show>
          <StorePropertiesCard editor={properties} />
          <For each={GENERAL_PREFERENCE_CARDS}>
            {layout => (
              <StorePreferencesCard
                layout={layout}
                resource={preferences}
                editor={editor}
              />
            )}
          </For>
        </>
      );
    }}
  </StorePageFrame>
);

/** The store's own record, as Stores keeps it: read and saved through the
 *  independent central's store API, so read only there. */
const createStoreRecord = (
  store: ConfiguredStore,
  renamed: (saved: { code: string; name: string }) => void
) => {
  const standalone = () => capabilityPasses('standaloneCentralData');
  const [recordData, { mutate }] = createResource(
    () =>
      standalone()
        ? { storeId: store.signedInStoreId, id: store.id }
        : undefined,
    async variables => {
      const result = await graphqlFetch(CentralStore, variables);
      return result.kind === 'success'
        ? result.data.centralServer.store.store
        : undefined;
    }
  );
  // Every store, for the supplying-store picker.
  const [storesData] = createResource(
    () => (standalone() ? store.signedInStoreId : undefined),
    async storeId => {
      const result = await graphqlFetch(CentralStores, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores.nodes
        : undefined;
    }
  );
  const saved = () => gated(recordData) ?? undefined;
  return {
    store: saved,
    stores: () => gated(storesData) ?? [],
    editor: createGeneralEditor({
      storeId: store.signedInStoreId,
      store: saved,
      loading: () => recordData.loading,
      onSaved: next => {
        mutate(next);
        renamed(next);
      },
    }),
  };
};

export default GeneralPage;
