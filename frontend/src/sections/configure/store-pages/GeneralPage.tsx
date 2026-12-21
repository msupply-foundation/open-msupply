import {
  createResource,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  type Component,
} from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { isCentralServer, isCentralStandalone } from '@/api/serverInfo';
import { t, tPlural } from '@/intl';
import { capabilityPasses } from '@/nav/navGates';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ImportIcon } from '@/ui/icons';
import { NameProperties } from '@/sections/settings/configuration/nameProperties.generated';
import {
  shownPropertyFields,
  type PropertyDefinition,
} from '@/sections/settings/store-editor/storeEditorLogic';
import {
  CentralStore,
  CentralStores,
} from '../store-records/storeRecords.generated';
import { createGeneralEditor, GeneralCard } from '../store-records/GeneralCard';
import { StorePageFrame, type ConfiguredStore } from './StorePageFrame';
import {
  createStorePropertiesEditor,
  StorePropertiesCard,
} from './StorePropertiesCard';
import {
  createStorePreferences,
  createStorePreferencesEditor,
  StorePreferencesCard,
} from './StorePreferencesCard';
import { GENERAL_PREFERENCE_CARDS } from './storePages';
import { ImportPropertiesModal } from './property-import/ImportPropertiesModal';

/*
 * Configure › Store › General (#3326): the store itself (name, code, site,
 * mode, supplying store, disabled; independent central only), its
 * properties, and how it looks. Import properties fills in many stores'
 * properties at once from a CSV file.
 */
const GeneralPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  const importing = createPropertiesImport();

  return (
    <>
      <StorePageFrame
        title={t('label.general')}
        actions={
          <Button
            variant="secondary"
            icon={<ImportIcon />}
            data-testid="import-properties-button"
            loading={importing.opening()}
            disabled={!hasPermission('NAME_PROPERTIES_MUTATE')}
            disabledReason={t('messages.edit-facility-properties-not-allowed')}
            onClick={() => void importing.open()}
          >
            {t('button.import-properties')}
          </Button>
        }
      >
        {(store, edit, renamed) => {
          const record = createStoreRecord(store, renamed);
          const properties = createStorePropertiesEditor(store, importing.run);
          const preferences = createStorePreferences(store);
          const editor = createStorePreferencesEditor(store, preferences);
          edit.setSections([
            record.editor.section,
            properties.section,
            editor.section,
          ]);
          return (
            <>
              <ImportNotice notice={importing.notice()} />
              <Show when={record.store()}>
                {saved => (
                  <GeneralCard
                    storeId={store.signedInStoreId}
                    store={saved()}
                    stores={record.stores()}
                    editor={record.editor}
                  />
                )}
              </Show>
              <StorePropertiesCard editor={properties} />
              <For each={GENERAL_PREFERENCE_CARDS}>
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
      <Show when={importing.definitions()}>
        {definitions => (
          <ImportPropertiesModal
            storeId={params.storeId}
            definitions={definitions()}
            onClose={importing.close}
            onSucceeded={importing.succeeded}
          />
        )}
      </Show>
    </>
  );
};

type ImportNoticeKind =
  { kind: 'none-configured' } | { kind: 'written'; count: number };

/** Import properties: fills in the properties of many stores from a CSV file,
 *  whichever store the page shows. What it did is said on the page, as the
 *  dialog closes when every row saved. */
const createPropertiesImport = () => {
  // The properties offered, read on each press; undefined = closed.
  const [definitions, setDefinitions] = createSignal<PropertyDefinition[]>();
  const [opening, setOpening] = createSignal(false);
  const [notice, setNotice] = createSignal<ImportNoticeKind>();
  const [run, setRun] = createSignal(0);

  const open = async () => {
    setNotice(undefined);
    setOpening(true);
    const result = await graphqlFetch(NameProperties, {});
    setOpening(false);
    if (result.kind !== 'success') return;
    const offered = shownPropertyFields(
      result.data.nameProperties.nodes,
      isCentralServer() && isCentralStandalone()
    );
    if (offered.length === 0) setNotice({ kind: 'none-configured' });
    else setDefinitions(offered);
  };
  // Read the page's store again on any close: a run that failed for some rows
  // still saved the others.
  const close = () => {
    setDefinitions(undefined);
    setRun(count => count + 1);
  };
  const succeeded = (count: number) => {
    close();
    setNotice({ kind: 'written', count });
  };
  return { definitions, opening, notice, run, open, close, succeeded };
};

const ImportNotice = (props: { notice: ImportNoticeKind | undefined }) => (
  <Switch>
    <Match when={props.notice?.kind === 'none-configured'}>
      <Alert severity="info" testId="no-properties-to-import">
        {t('error.no-properties-to-import')}
      </Alert>
    </Match>
    <Match when={props.notice?.kind === 'written' ? props.notice : undefined}>
      {written => (
        <Alert severity="success" testId="import-properties-done">
          {tPlural('messages.import-facilities-updated', written().count)}
        </Alert>
      )}
    </Match>
  </Switch>
);

/** The store's own record, as Stores keeps it: read and saved through the
 *  independent central's store API, so read only there. */
const createStoreRecord = (
  store: ConfiguredStore,
  renamed: (saved: { code: string; name: string }) => void
) => {
  const standalone = () => capabilityPasses('standaloneCentralData');
  const [recordData, { mutate }] = createResource(
    () =>
      standalone()
        ? { storeId: store.signedInStoreId, id: store.id }
        : undefined,
    async variables => {
      const result = await graphqlFetch(CentralStore, variables);
      return result.kind === 'success'
        ? result.data.centralServer.store.store
        : undefined;
    }
  );
  // Every store, for the supplying-store picker.
  const [storesData] = createResource(
    () => (standalone() ? store.signedInStoreId : undefined),
    async storeId => {
      const result = await graphqlFetch(CentralStores, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores.nodes
        : undefined;
    }
  );
  const saved = () => gated(recordData) ?? undefined;
  return {
    store: saved,
    stores: () => gated(storesData) ?? [],
    editor: createGeneralEditor({
      storeId: store.signedInStoreId,
      store: saved,
      loading: () => recordData.loading,
      onSaved: next => {
        mutate(next);
        renamed(next);
      },
    }),
  };
};

export default GeneralPage;
