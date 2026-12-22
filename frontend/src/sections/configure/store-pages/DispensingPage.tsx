import { For, type Component } from 'solid-js';
import { t } from '@/intl';
import { DispensingCard } from '../store-records/PreferenceCards';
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
import { DISPENSING_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › Dispensing (#3326): the store's dispensing and
 * prescription settings.
 */
const DispensingPage: Component = () => (
  <StorePageFrame title={t('dispensing')}>
    {(store, edit) => {
      const legacy = createLegacyPreferences(store);
      const preferences = createStorePreferences(store);
      const editor = createStorePreferencesEditor(store, preferences);
      edit.setSections([legacy.editor.section, editor.section]);
      return (
        <>
          <LegacyPreferencesCard legacy={legacy}>
            {saved => (
              <DispensingCard
                title={t('prescriptions')}
                preferences={saved()}
                editor={legacy.editor}
              />
            )}
          </LegacyPreferencesCard>
          <For each={DISPENSING_PREFERENCE_CARDS}>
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

export default DispensingPage;
