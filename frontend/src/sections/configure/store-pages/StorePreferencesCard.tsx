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
import { StoreSectionCard } from './StoreSectionCard';
import type { SectionEditor } from './pageEdit';
import type { ConfiguredStore } from './StorePageFrame';
import { cardPreferences, type StorePreferenceCardLayout } from './storePages';

/*
 * The store preferences open mSupply owns (server PrefKey, prefType STORE) on
 * a Configure › Store page (#3326), a card per topic (storePages.ts). The
 * same rows as the store editor's Preferences tab, read from the same query
 * and saved by the same per-preference write: on a central server, by a user
 * with Edit central data. The page's Save writes every card's changes at
 * once.
 */

export interface StorePreferencesResource {
  preferences: Accessor<StorePreference[]>;
  loaded: Accessor<boolean>;
  loading: Accessor<boolean>;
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
    loading: () => data.loading,
    refetch: async () => refetch(),
  };
};

/** The draft of every preference on one page, saved in one write by the
 *  page's Save. Each card shows its own keys of it. */
export const createStorePreferencesEditor = (
  store: ConfiguredStore,
  resource: StorePreferencesResource
) => {
  // undefined = viewing; a draft = editing.
  const [draft, setDraft] = createSignal<PreferenceDraft>();
  const [saving, setSaving] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const editable = () =>
    canEditPreferences({
      canEditCentralData: hasPermission('EDIT_CENTRAL_DATA'),
      isCentralServer: isCentralServer(),
    });

  const save = async (): Promise<boolean> => {
    const current = draft();
    const variables =
      current &&
      buildPreferencesVariables(current, store.signedInStoreId, store.id);
    if (saving() || !variables) return false;
    setSaving(true);
    setFailed(false);
    const result = await graphqlFetch(UpsertStorePreferences, variables, {
      returnGraphqlErrors: true,
    });
    const ok =
      result.kind === 'success' &&
      result.data.centralServer.preferences.upsertPreferences.ok;
    if (ok) {
      await resource.refetch();
      // A saved preference feeds live surfaces (the guards, the bottom bar's
      // store colour), but only when it is the store you are working in.
      if (store.isOwnStore) void refetchStoreContext(store.signedInStoreId);
      setDraft(undefined);
    } else {
      setFailed(true);
    }
    setSaving(false);
    return ok;
  };

  const section: SectionEditor = {
    open: () => {
      setFailed(false);
      setDraft({});
    },
    close: () => {
      setFailed(false);
      setDraft(undefined);
    },
    changed: () => Object.keys(draft() ?? {}).length > 0,
    valid: () => true,
    save,
    loading: () => resource.loading(),
    editable: () => editable() && resource.loaded(),
  };

  return {
    draft,
    saving,
    failed,
    stage: (preference: StorePreference, value: unknown) =>
      setDraft(current =>
        current ? stagePreference(current, preference, value) : current
      ),
    section,
  };
};

export type StorePreferencesEditor = ReturnType<
  typeof createStorePreferencesEditor
>;

export const StorePreferencesCard = (props: {
  layout: StorePreferenceCardLayout;
  resource: StorePreferencesResource;
  editor: StorePreferencesEditor;
}) => {
  const shown = () =>
    cardPreferences(props.resource.preferences(), props.layout.keys);
  // A failed save is reported on each card with a change in it.
  const failedHere = () =>
    props.editor.failed() &&
    props.layout.keys.some(key => key in (props.editor.draft() ?? {}));

  return (
    <Show when={shown().length > 0}>
      <StoreSectionCard
        title={t(props.layout.titleKey)}
        testId={`store-preferences-${props.layout.id}-card`}
        error={failedHere() ? t('error.problem-saving') : undefined}
      >
        <StorePreferencesPanel
          preferences={props.resource.preferences()}
          keys={props.layout.keys}
          draft={props.editor.draft() ?? {}}
          disabled={props.editor.draft() === undefined || props.editor.saving()}
          loading={!props.resource.loaded()}
          onStage={props.editor.stage}
        />
      </StoreSectionCard>
    </Show>
  );
};
