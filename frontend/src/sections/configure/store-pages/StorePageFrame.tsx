import { createResource, Show, type JSX } from 'solid-js';
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { StoreSearch } from '@/domain/store';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { DetailCanvas } from '@/ui/layout/Detail/DetailCanvas';
import { HStack } from '@/ui/layout/Stack/HStack';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ConfigureStore } from './storePages.generated';
import { storeQuery } from './storeQuery';

/*
 * The frame of one store's Configure pages (#3326): Store › General,
 * Features, Stock & stocktakes, Ordering, Shipments & returns, Dispensing.
 * Each shows one store: the one in `?store=` (opened from Stores, or picked
 * here), else the store you are signed in to.
 *
 * Under the title the store picker names the store and switches to another,
 * staying on the same page (the Configure index carries `?store=` from page
 * to page, so the whole Store group stays on it). Another store is marked,
 * with a way back to your own. Switching drops any card left open: the cards
 * are made afresh for each store, so an edit never lands on the wrong one.
 */
export interface ConfiguredStore {
  /** The store the admin is signed in to: it authorises every call. */
  signedInStoreId: string;
  /** The store being set up. */
  id: string;
  code: string;
  name: string;
  /** Its name record, which holds its properties. */
  nameId: string;
  isOwnStore: boolean;
}

export const StorePageFrame = (props: {
  title: string;
  children: (store: ConfiguredStore) => JSX.Element;
}) => {
  const params = useParams<{ storeId: string }>();
  const [searchParams] = useSearchParams<{ store?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const forStoreId = () => searchParams.store || params.storeId;

  // `null`: the server has no such store; undefined: the read failed (the
  // global error modal has it), so the spinner stays. The first read is the
  // page's own load; a switch reads through the `.state` gate below, so the
  // page never suspends under the picker.
  const [storeData] = createResource(
    () => ({ storeId: params.storeId, id: forStoreId() }),
    async ({ storeId, id }) => {
      const result = await graphqlFetch(ConfigureStore, { storeId, id });
      return result.kind === 'success'
        ? (result.data.stores.nodes[0] ?? null)
        : undefined;
    }
  );
  const node = () => gated(storeData) ?? undefined;

  const store = (): ConfiguredStore | undefined => {
    const current = node();
    return current
      ? {
          signedInStoreId: params.storeId,
          id: current.id,
          code: current.code,
          name: current.storeName,
          nameId: current.name.id,
          isOwnStore: current.id === params.storeId,
        }
      : undefined;
  };

  const goTo = (id: string) =>
    navigate(`${location.pathname}${storeQuery(id, params.storeId)}`);

  return (
    <ConfigurePageFrame title={props.title} scope={t('configure.store.scope')}>
      <DetailCanvas scroll>
        <HStack gap="md" align="end" wrap>
          <StoreSearch
            label={t('configure.store.picker')}
            inputTestId="configure-store-picker"
            selected={node()}
            onSelect={picked => {
              if (picked && picked.id !== forStoreId()) goTo(picked.id);
            }}
          />
        </HStack>
        <Show when={store() && !store()?.isOwnStore}>
          <Alert severity="info" testId="configure-store-other-store">
            <HStack gap="md" align="center" justify="between" wrap>
              <span>
                {t('configure.store.other-store', {
                  store: store()?.name ?? '',
                })}
              </span>
              <Button
                variant="secondary"
                size="small"
                data-testid="configure-store-back-to-own"
                onClick={() => goTo(params.storeId)}
              >
                {t('configure.store.back-to-own-store')}
              </Button>
            </HStack>
          </Alert>
        </Show>
        <Show when={notFound(storeData)}>
          <NotFoundNotice
            testId="store-not-found-notice"
            title={t('configure.store-records.not-found')}
            description={t('configure.store-records.error.not-found')}
            onClose={() => goTo(params.storeId)}
          />
        </Show>
        <Show when={store()?.id} keyed fallback={<Spinner center />}>
          {_id => {
            const current = store();
            return current ? props.children(current) : null;
          }}
        </Show>
      </DetailCanvas>
    </ConfigurePageFrame>
  );
};
