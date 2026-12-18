import { createResource, createSignal, Show, type Accessor } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { isCentralServer } from '@/api/serverInfo';
import { t } from '@/intl';
import { hasPermission, refetchStoreContext } from '@/store/storeContext';
import {
  StorePreferences,
  UpsertStorePreferences,
} from '@/sections/settings/store-editor/storeEditor.generated';
import {
  buildPreferencesVariables,
  canEditPreferences,
  stagePreference,
  type PreferenceDraft,
  type StorePreference,
} from '@/sections/settings/store-editor/storeEditorLogic';
import { StorePreferencesPanel } from '@/sections/settings/store-editor/StorePreferencesPanel';
import { EditableCard } from '../store-records/EditableCard';
import type { ConfiguredStore } from './StorePageFrame';
import { cardPreferences, type StorePreferenceCardLayout } from './storePages';

/*
 * The store preferences open mSupply owns (server PrefKey, prefType STORE) on
 * a Configure › Store page (#3326), a card per topic (storePages.ts). The
 * same rows as the store editor's Preferences tab, read from the same query
 * and saved by the same per-preference write: on a central server, by a user
 * with Edit central data.
 */

export interface StorePreferencesResource {
  preferences: Accessor<StorePreference[]>;
  loaded: Accessor<boolean>;
  refetch: () => Promise<unknown>;
}

/** One store's preferences, read once for all the cards on its page. Read
 *  without suspending: a switch of store makes it afresh under an open page. */
export const createStorePreferences = (
  store: ConfiguredStore
): StorePreferencesResource => {
  const [data, { refetch }] = createResource(
    () => store.id,
    async storeId => {
      const result = await graphqlFetch(StorePreferences, { storeId });
      return result.kind === 'success'
        ? result.data.preferenceDescriptions
        : undefined;
    }
  );
  return {
    preferences: () => gated(data) ?? [],
    loaded: () => gated(data) !== undefined,
    refetch: async () => refetch(),
  };
};

export const StorePreferencesCard = (props: {
  store: ConfiguredStore;
  layout: StorePreferenceCardLayout;
  resource: StorePreferencesResource;
}) => {
  // undefined = viewing; a draft = editing.
  const [draft, setDraft] = createSignal<PreferenceDraft>();
  const [saving, setSaving] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const shown = () =>
    cardPreferences(props.resource.preferences(), props.layout.keys);
  const editable = () =>
    canEditPreferences({
      canEditCentralData: hasPermission('EDIT_CENTRAL_DATA'),
      isCentralServer: isCentralServer(),
    });

  const save = async () => {
    const current = draft();
    const variables =
      current &&
      buildPreferencesVariables(
        current,
        props.store.signedInStoreId,
        props.store.id
      );
    if (saving() || !variables) return;
    setSaving(true);
    setFailed(false);
    const result = await graphqlFetch(UpsertStorePreferences, variables, {
      returnGraphqlErrors: true,
    });
    const ok =
      result.kind === 'success' &&
      result.data.centralServer.preferences.upsertPreferences.ok;
    if (ok) {
      await props.resource.refetch();
      // A saved preference feeds live surfaces (the guards, the bottom bar's
      // store colour), but only when it is the store you are working in.
      if (props.store.isOwnStore)
        void refetchStoreContext(props.store.signedInStoreId);
      setDraft(undefined);
    } else {
      setFailed(true);
    }
    setSaving(false);
  };

  return (
    <Show when={shown().length > 0}>
      <EditableCard
        title={t(props.layout.titleKey)}
        testId={`store-preferences-${props.layout.id}-card`}
        editing={draft() !== undefined}
        saving={saving()}
        canSave={Object.keys(draft() ?? {}).length > 0}
        canEdit={editable() && props.resource.loaded()}
        error={failed() ? t('error.problem-saving') : undefined}
        onEdit={() => {
          setFailed(false);
          setDraft({});
        }}
        onCancel={() => {
          setFailed(false);
          setDraft(undefined);
        }}
        onSave={() => void save()}
      >
        <StorePreferencesPanel
          preferences={props.resource.preferences()}
          keys={props.layout.keys}
          draft={draft() ?? {}}
          disabled={draft() === undefined || saving()}
          loading={!props.resource.loaded()}
          onStage={(preference, value) =>
            setDraft(current =>
              current ? stagePreference(current, preference, value) : current
            )
          }
        />
      </EditableCard>
    </Show>
  );
};
