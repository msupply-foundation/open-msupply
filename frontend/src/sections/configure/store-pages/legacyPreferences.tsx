import { createResource, Show, type Accessor, type JSX } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { capabilityPasses } from '@/nav/navGates';
import { CentralStorePreferences } from '../store-records/storeRecords.generated';
import {
  createPreferencesEditor,
  type PreferencesEditor,
} from '../store-records/PreferenceCards';
import type { StorePreferences } from '../store-records/preferencesEditor';
import type { ConfiguredStore } from './StorePageFrame';

/*
 * The 17 legacy store preferences (the store_preference row legacy mSupply
 * used to own) on a Configure › Store page: only on an independent central,
 * for a user with Edit central data, the only place the server serves and
 * saves them (centralServer, standalone only). Elsewhere the page shows the
 * preferences open mSupply owns and leaves these out, and they are never read.
 */
export interface LegacyPreferences {
  /** The saved preferences; undefined until read, and where not served. */
  preferences: Accessor<StorePreferences | undefined>;
  editor: PreferencesEditor;
}

export const createLegacyPreferences = (
  store: ConfiguredStore
): LegacyPreferences => {
  const [data, { mutate }] = createResource(
    () =>
      capabilityPasses('standaloneCentralData')
        ? { storeId: store.signedInStoreId, forStoreId: store.id }
        : undefined,
    async variables => {
      const result = await graphqlFetch(CentralStorePreferences, variables);
      return result.kind === 'success'
        ? result.data.centralServer.storePreference.storePreferences
        : undefined;
    }
  );
  const preferences = () => gated(data) ?? undefined;
  return {
    preferences,
    editor: createPreferencesEditor({
      storeId: store.signedInStoreId,
      forStoreId: store.id,
      preferences,
      loading: () => data.loading,
      onSaved: saved => mutate(saved),
    }),
  };
};

/** Renders its card once the legacy preferences are read. */
export const LegacyPreferencesCard = (props: {
  legacy: LegacyPreferences;
  children: (preferences: Accessor<StorePreferences>) => JSX.Element;
}) => (
  <Show when={props.legacy.preferences()}>
    {preferences => props.children(preferences)}
  </Show>
);
