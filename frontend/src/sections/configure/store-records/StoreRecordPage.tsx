import { createResource, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { t } from '@/intl';
import { storePath } from '@/nav/storeRelativePath';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { DetailCanvas } from '@/ui/layout/Detail/DetailCanvas';
import { RecordHeader } from '@/ui/layout/Detail/RecordHeader';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import {
  CentralStore,
  CentralStorePreferences,
  CentralStores,
} from './storeRecords.generated';
import { modeLabel } from './StoreFields';
import { GeneralCard } from './GeneralCard';
import {
  DispensingCard,
  FeaturesCard,
  OrderingCard,
  ShipmentsCard,
  StockCard,
} from './PreferenceCards';

/*
 * Configure › Store › Stores › a store (#3326): its General panel (name,
 * code, site, mode, supplying store, disabled) and its 17 legacy store
 * preferences in five panels, each edited in place and saved on its own Save.
 * A save answers with the saved record, which the page shows at once without
 * reading it again.
 *
 * `storeId` in the URL is the store the admin is signed in to (it authorises
 * every call); `id` is the store being edited.
 */
const StoreRecordPage: Component = () => {
  const params = useParams<{ storeId: string; id: string }>();
  const navigate = useNavigate();
  const listPath = () => storePath(params.storeId, 'configure/store-records');

  // `null`: the server has no such store; undefined: the read failed (the
  // global error modal has it), so the spinner stays.
  const [storeData, { mutate: setStore }] = createResource(
    () => ({ storeId: params.storeId, id: params.id }),
    async ({ storeId, id }) => {
      const result = await graphqlFetch(CentralStore, { storeId, id });
      return result.kind === 'success'
        ? result.data.centralServer.store.store
        : undefined;
    }
  );
  // Non-suspending: a save replaces the store under its open panels.
  const store = () => gated(storeData) ?? undefined;

  const [preferencesData, { mutate: setPreferences }] = createResource(
    () => ({ storeId: params.storeId, forStoreId: params.id }),
    async variables => {
      const result = await graphqlFetch(CentralStorePreferences, variables);
      return result.kind === 'success'
        ? result.data.centralServer.storePreference.storePreferences
        : undefined;
    }
  );
  const preferences = () => gated(preferencesData) ?? undefined;

  // Every store, for the supplying-store picker.
  const [storesData] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralStores, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores.nodes
        : undefined;
    }
  );
  const stores = () => gated(storesData) ?? [];

  return (
    <ConfigurePageFrame title={t('stores')} fillBody>
      <Show when={notFound(storeData)}>
        <NotFoundNotice
          testId="store-not-found-notice"
          title={t('configure.store-records.not-found')}
          description={t('configure.store-records.error.not-found')}
          onClose={() => navigate(listPath())}
        />
      </Show>
      <Show when={store()} fallback={<Spinner center />}>
        {current => (
          <DetailCanvas scroll>
            <RecordHeader
              back={{ label: t('stores'), to: listPath() }}
              title={current().name}
              facts={[
                current().code,
                current().siteName ?? String(current().siteId),
                modeLabel(current().storeMode),
                ...(current().isDisabled
                  ? [t('configure.store-records.disabled')]
                  : []),
              ]}
            />
            <GeneralCard
              storeId={params.storeId}
              store={current()}
              stores={stores()}
              onSaved={saved => setStore(saved)}
            />
            <Show when={preferences()}>
              {saved => (
                <>
                  <FeaturesCard
                    storeId={params.storeId}
                    forStoreId={current().id}
                    preferences={saved()}
                    onSaved={saved => setPreferences(saved)}
                  />
                  <OrderingCard
                    storeId={params.storeId}
                    forStoreId={current().id}
                    preferences={saved()}
                    onSaved={saved => setPreferences(saved)}
                  />
                  <StockCard
                    storeId={params.storeId}
                    forStoreId={current().id}
                    preferences={saved()}
                    onSaved={saved => setPreferences(saved)}
                  />
                  <ShipmentsCard
                    storeId={params.storeId}
                    forStoreId={current().id}
                    preferences={saved()}
                    onSaved={saved => setPreferences(saved)}
                  />
                  <DispensingCard
                    storeId={params.storeId}
                    forStoreId={current().id}
                    preferences={saved()}
                    onSaved={saved => setPreferences(saved)}
                  />
                </>
              )}
            </Show>
          </DetailCanvas>
        )}
      </Show>
    </ConfigurePageFrame>
  );
};

export default StoreRecordPage;
