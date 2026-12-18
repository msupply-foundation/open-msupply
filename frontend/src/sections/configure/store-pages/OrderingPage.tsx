import { For, type Component } from 'solid-js';
import { isCentralServer } from '@/api/serverInfo';
import { t } from '@/intl';
import { hasPermission } from '@/store/storeContext';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { ConsumptionEstimatesPanel } from '@/sections/settings/store-editor/ConsumptionEstimatesPanel';
import { canEditPreferences } from '@/sections/settings/store-editor/storeEditorLogic';
import { OrderingCard } from '../store-records/PreferenceCards';
import { StorePageFrame, type ConfiguredStore } from './StorePageFrame';
import { LegacyPreferences } from './legacyPreferences';
import {
  createStorePreferences,
  StorePreferencesCard,
} from './StorePreferencesCard';
import { ORDERING_PREFERENCE_CARDS } from './storePages';

/*
 * Configure › Store › Ordering (#3326): stock levels, approvals, orders and
 * purchasing, and the store's consumption estimates.
 */
const OrderingPage: Component = () => (
  <StorePageFrame title={t('title.ordering')}>
    {store => {
      const preferences = createStorePreferences(store);
      return (
        <>
          <LegacyPreferences store={store}>
            {(saved, onSaved) => (
              <OrderingCard
                title={t('configure.store.card.stock-levels')}
                storeId={store.signedInStoreId}
                forStoreId={store.id}
                preferences={saved()}
                onSaved={onSaved}
              />
            )}
          </LegacyPreferences>
          <For each={ORDERING_PREFERENCE_CARDS}>
            {layout => (
              <StorePreferencesCard
                store={store}
                layout={layout}
                resource={preferences}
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
 *  uploaded, checked and saved by its own actions, not by a card's Save. */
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
