import { For, type Component } from 'solid-js';
import { t } from '@/intl';
import { ShipmentsCard } from '../store-records/PreferenceCards';
import { StorePageFrame } from './StorePageFrame';
import { LegacyPreferences } from './legacyPreferences';
import {
  createStorePreferences,
  StorePreferencesCard,
} from './StorePreferencesCard';
import { SHIPMENTS_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › Shipments & returns (#3326): how the store receives,
 * issues and returns stock.
 */
const ShipmentsPage: Component = () => (
  <StorePageFrame title={t('configure.store-records.group.shipments')}>
    {store => {
      const preferences = createStorePreferences(store);
      return (
        <>
          <LegacyPreferences store={store}>
            {(saved, onSaved) => (
              <ShipmentsCard
                title={t('configure.store.card.currency-linking')}
                storeId={store.signedInStoreId}
                forStoreId={store.id}
                preferences={saved()}
                onSaved={onSaved}
              />
            )}
          </LegacyPreferences>
          <For each={SHIPMENTS_PREFERENCE_CARDS}>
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

export default ShipmentsPage;
