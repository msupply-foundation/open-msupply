import { For, type Component } from 'solid-js';
import { t } from '@/intl';
import { DispensingCard } from '../store-records/PreferenceCards';
import { StorePageFrame } from './StorePageFrame';
import { LegacyPreferences } from './legacyPreferences';
import {
  createStorePreferences,
  StorePreferencesCard,
} from './StorePreferencesCard';
import { DISPENSING_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › Dispensing (#3326): the store's dispensing and
 * prescription settings.
 */
const DispensingPage: Component = () => (
  <StorePageFrame title={t('dispensing')}>
    {store => {
      const preferences = createStorePreferences(store);
      return (
        <>
          <LegacyPreferences store={store}>
            {(saved, onSaved) => (
              <DispensingCard
                title={t('prescriptions')}
                storeId={store.signedInStoreId}
                forStoreId={store.id}
                preferences={saved()}
                onSaved={onSaved}
              />
            )}
          </LegacyPreferences>
          <For each={DISPENSING_PREFERENCE_CARDS}>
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

export default DispensingPage;
