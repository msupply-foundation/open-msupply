import { createResource, Show, type Accessor, type JSX } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { capabilityPasses } from '@/nav/navGates';
import { CentralStorePreferences } from '../store-records/storeRecords.generated';
import type { StorePreferences } from '../store-records/preferencesEditor';
import type { ConfiguredStore } from './StorePageFrame';

/*
 * The 17 legacy store preferences (the store_preference row legacy mSupply
 * used to own) on a Configure › Store page: only on an independent central,
 * for a user with Edit central data, the only place the server serves and
 * saves them (centralServer, standalone only). Elsewhere the page shows the
 * preferences open mSupply owns and leaves these out.
 */
export const LegacyPreferences = (props: {
  store: ConfiguredStore;
  children: (
    preferences: Accessor<StorePreferences>,
    onSaved: (saved: StorePreferences) => void
  ) => JSX.Element;
}) => {
  const [data, { mutate }] = createResource(
    () =>
      capabilityPasses('standaloneCentralData')
        ? {
            storeId: props.store.signedInStoreId,
            forStoreId: props.store.id,
          }
        : undefined,
    async variables => {
      const result = await graphqlFetch(CentralStorePreferences, variables);
      return result.kind === 'success'
        ? result.data.centralServer.storePreference.storePreferences
        : undefined;
    }
  );
  return (
    <Show when={gated(data) ?? undefined}>
      {preferences => props.children(preferences, saved => mutate(saved))}
    </Show>
  );
};
