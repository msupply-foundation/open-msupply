import { For, type Component } from 'solid-js';
import { t } from '@/intl';
import { ShipmentsCard } from '../store-records/PreferenceCards';
import { StorePageFrame } from './StorePageFrame';
import {
  createLegacyPreferences,
  LegacyPreferencesCard,
} from './legacyPreferences';
import {
  createStorePreferences,
  createStorePreferencesEditor,
  StorePreferencesCard,
} from './StorePreferencesCard';
import { SHIPMENTS_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › Shipments & returns (#3326): how the store receives,
 * issues and returns stock.
 */
const ShipmentsPage: Component = () => (
  <StorePageFrame title={t('configure.store-records.group.shipments')}>
    {(store, edit) => {
      const legacy = createLegacyPreferences(store);
      const preferences = createStorePreferences(store);
      const editor = createStorePreferencesEditor(store, preferences);
      edit.setSections([legacy.editor.section, editor.section]);
      return (
        <>
          <LegacyPreferencesCard legacy={legacy}>
            {saved => (
              <ShipmentsCard
                title={t('configure.store.card.currency-linking')}
                preferences={saved()}
                editor={legacy.editor}
              />
            )}
          </LegacyPreferencesCard>
          <For each={SHIPMENTS_PREFERENCE_CARDS}>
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

export default ShipmentsPage;
