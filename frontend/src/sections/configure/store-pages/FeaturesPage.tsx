import type { Component } from 'solid-js';
import { t } from '@/intl';
import { FeaturesCard } from '../store-records/PreferenceCards';
import { StorePageFrame } from './StorePageFrame';
import {
  createLegacyPreferences,
  LegacyPreferencesCard,
} from './legacyPreferences';

/*
 * Configure › Store › Features (#3326): the modules the store has (programs,
 * vaccines and cold chain). Independent central only, as the preferences
 * behind them are saved only there.
 */
const FeaturesPage: Component = () => (
  <StorePageFrame title={t('configure.store-records.group.features')}>
    {(store, edit) => {
      const legacy = createLegacyPreferences(store);
      edit.setSections([legacy.editor.section]);
      return (
        <LegacyPreferencesCard legacy={legacy}>
          {saved => (
            <FeaturesCard
              title={t('configure.store.card.modules')}
              preferences={saved()}
              editor={legacy.editor}
            />
          )}
        </LegacyPreferencesCard>
      );
    }}
  </StorePageFrame>
);

export default FeaturesPage;
