import { For, type Component } from 'solid-js';
import { t } from '@/intl';
import { StockCard } from '../store-records/PreferenceCards';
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
import { STOCK_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › Stock & stocktakes (#3326): the store's stock, expiry
 * and stocktake settings.
 */
const StockPage: Component = () => (
  <StorePageFrame title={t('configure.store-records.group.stock')}>
    {(store, edit) => {
      const legacy = createLegacyPreferences(store);
      const preferences = createStorePreferences(store);
      const editor = createStorePreferencesEditor(store, preferences);
      edit.setSections([legacy.editor.section, editor.section]);
      return (
        <>
          <LegacyPreferencesCard legacy={legacy}>
            {saved => (
              <StockCard
                title={t('stock')}
                preferences={saved()}
                editor={legacy.editor}
              />
            )}
          </LegacyPreferencesCard>
          <For each={STOCK_PREFERENCE_CARDS}>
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

export default StockPage;
