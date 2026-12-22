import { For, type Component } from 'solid-js';
import { isCentralServer } from '@/api/serverInfo';
import { t } from '@/intl';
import { hasPermission } from '@/store/storeContext';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { ConsumptionEstimatesPanel } from '@/sections/settings/store-editor/ConsumptionEstimatesPanel';
import { canEditPreferences } from '@/sections/settings/store-editor/storeEditorLogic';
import { OrderingCard } from '../store-records/PreferenceCards';
import { StorePageFrame, type ConfiguredStore } from './StorePageFrame';
import {
  createLegacyPreferences,
  LegacyPreferencesCard,
} from './legacyPreferences';
import {
  createStorePreferences,
  createStorePreferencesEditor,
  StorePreferencesCard,
} from './StorePreferencesCard';
import { ORDERING_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › Ordering (#3326): stock levels, approvals, orders and
 * purchasing, and the store's consumption estimates.
 */
const OrderingPage: Component = () => (
  <StorePageFrame title={t('title.ordering')}>
    {(store, edit) => {
      const legacy = createLegacyPreferences(store);
      const preferences = createStorePreferences(store);
      const editor = createStorePreferencesEditor(store, preferences);
      edit.setSections([legacy.editor.section, editor.section]);
      return (
        <>
          <LegacyPreferencesCard legacy={legacy}>
            {saved => (
              <OrderingCard
                title={t('configure.store.card.stock-levels')}
                preferences={saved()}
                editor={legacy.editor}
              />
            )}
          </LegacyPreferencesCard>
          <For each={ORDERING_PREFERENCE_CARDS}>
            {layout => (
              <StorePreferencesCard
                layout={layout}
                resource={preferences}
                editor={editor}
              />
            )}
          </For>
          <ConsumptionEstimatesCard store={store} />
        </>
      );
    }}
  </StorePageFrame>
);

/** Estimated monthly consumption for a store with no history of its own:
 *  uploaded, checked and saved by its own actions, not by the page's Save. */
const ConsumptionEstimatesCard = (props: { store: ConfiguredStore }) => (
  <DetailCard
    title={t('label.consumption-estimates')}
    surface="panel"
    testId="store-consumption-estimates-card"
  >
    <ConsumptionEstimatesPanel
      storeId={props.store.signedInStoreId}
      forStoreId={props.store.id}
      editable={canEditPreferences({
        canEditCentralData: hasPermission('EDIT_CENTRAL_DATA'),
        isCentralServer: isCentralServer(),
      })}
    />
  </DetailCard>
);

export default OrderingPage;
