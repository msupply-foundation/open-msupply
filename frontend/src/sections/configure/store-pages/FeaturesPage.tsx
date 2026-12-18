import type { Component } from 'solid-js';
import { t } from '@/intl';
import { FeaturesCard } from '../store-records/PreferenceCards';
import { StorePageFrame } from './StorePageFrame';
import { LegacyPreferences } from './legacyPreferences';

/*
 * Configure › Store › Features (#3326): the modules the store has (programs,
 * vaccines and cold chain). Independent central only, as the preferences
 * behind them are saved only there.
 */
const FeaturesPage: Component = () => (
  <StorePageFrame title={t('configure.store-records.group.features')}>
    {store => (
      <LegacyPreferences store={store}>
        {(saved, onSaved) => (
          <FeaturesCard
            title={t('configure.store.card.modules')}
            storeId={store.signedInStoreId}
            forStoreId={store.id}
            preferences={saved()}
            onSaved={onSaved}
          />
        )}
      </LegacyPreferences>
    )}
  </StorePageFrame>
);

export default FeaturesPage;
