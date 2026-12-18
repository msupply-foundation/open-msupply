import { For, type Component } from 'solid-js';
import { t } from '@/intl';
import { StockCard } from '../store-records/PreferenceCards';
import { StorePageFrame } from './StorePageFrame';
import { LegacyPreferences } from './legacyPreferences';
import {
  createStorePreferences,
  StorePreferencesCard,
} from './StorePreferencesCard';
import { STOCK_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › Stock & stocktakes (#3326): the store's stock, expiry
 * and stocktake settings.
 */
const StockPage: Component = () => (
  <StorePageFrame title={t('configure.store-records.group.stock')}>
    {store => {
      const preferences = createStorePreferences(store);
      return (
        <>
          <LegacyPreferences store={store}>
            {(saved, onSaved) => (
              <StockCard
                title={t('stock')}
                storeId={store.signedInStoreId}
                forStoreId={store.id}
                preferences={saved()}
                onSaved={onSaved}
              />
            )}
          </LegacyPreferences>
          <For each={STOCK_PREFERENCE_CARDS}>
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

export default StockPage;
