import { createMemo, createSignal, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { storePath } from '@/nav/storeRelativePath';
import { LinkButton } from '@/ui/elements/buttons/LinkButton';
import { ToggleSwitch } from '@/ui/elements/inputs/ToggleSwitch';
import { Text } from '@/ui/elements/typography/Text';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { Property, PropertyList, Unset } from '@/ui/layout/Detail/PropertyList';
import type { SaveOutcome } from '../shared/saveOutcome';
import { UpdateCentralStore } from './storeRecords.generated';
import {
  canSaveStore,
  draftFromStore,
  savedStore,
  storeChanged,
  supplyingStoreChoices,
  updateInput,
  updateStoreOutcome,
  type CentralStore,
  type StoreDraft,
  type StoreField,
} from './storeEditor';
import {
  createSites,
  modeLabel,
  siteLabel,
  storeLabel,
  StoreFields,
  StoreStatusBadge,
} from './StoreFields';
import { StoreSectionCard } from '../store-pages/StoreSectionCard';
import type { SectionEditor } from '../store-pages/pageEdit';

/*
 * Store › General's store card: the store's name, code, site, mode, the
 * store that supplies it, and whether it is disabled — opened and saved by
 * the page's Edit and Save. Links to its name record (address, phone and so
 * on), which is edited there; its facility properties are a card of their
 * own beside it.
 */

/** The store record's draft, opened and saved by its page. */
export const createGeneralEditor = (props: {
  /** The store the admin is signed in to: it authorises the save. */
  storeId: string;
  /** The saved record; undefined until read. */
  store: () => CentralStore | undefined;
  /** The saved record is still being read. */
  loading: () => boolean;
  onSaved: (store: CentralStore) => void;
}) => {
  // undefined = viewing; a draft = editing.
  const [draft, setDraft] = createSignal<StoreDraft>();
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: StoreField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: StoreField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<StoreDraft>) => {
    const current = draft();
    if (!current) return;
    setDraft({ ...current, ...patch });
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  const show = (outcome: SaveOutcome<StoreField>) => {
    switch (outcome.kind) {
      case 'saved':
        setDraft(undefined);
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.store-records.save-error')} ${outcome.description}`,
        });
        return;
      case 'failed':
        return;
    }
  };

  const save = async (): Promise<boolean> => {
    const current = draft();
    const store = props.store();
    if (saving() || !current || !store || !canSaveStore(current)) return false;
    setSaving(true);
    setError(undefined);
    const result = await graphqlFetch(UpdateCentralStore, {
      storeId: props.storeId,
      input: updateInput(store, current),
    });
    setSaving(false);
    const saved = savedStore(result);
    if (saved) props.onSaved(saved);
    const outcome = updateStoreOutcome(result);
    show(outcome);
    return outcome.kind === 'saved';
  };

  const section: SectionEditor = {
    open: () => {
      const store = props.store();
      if (!store) return;
      setError(undefined);
      setDraft(draftFromStore(store));
    },
    close: () => {
      setError(undefined);
      setDraft(undefined);
    },
    changed: () => {
      const current = draft();
      const store = props.store();
      return !!current && !!store && storeChanged(store, current);
    },
    // No name, code or site: the page's Save waits for them.
    valid: () => {
      const current = draft();
      return !current || canSaveStore(current);
    },
    save,
    loading: () => props.loading(),
    editable: () => props.store() !== undefined,
  };

  return { draft, saving, update, errorOn, section };
};

export type GeneralEditor = ReturnType<typeof createGeneralEditor>;

export const GeneralCard = (props: {
  /** The store the admin is signed in to: it links to its name record. */
  storeId: string;
  store: CentralStore;
  /** Every store, for the supplying-store picker. */
  stores: CentralStore[];
  editor: GeneralEditor;
}) => {
  const sites = createSites();
  const draft = () => props.editor.draft();
  const saving = () => props.editor.saving();
  const update = (patch: Partial<StoreDraft>) => props.editor.update(patch);
  const errorOn = (field: StoreField | 'form') => props.editor.errorOn(field);

  const chosenSupplier = createMemo(() => draft()?.supplyingStoreId ?? null);
  const supplyingStores = createMemo(() =>
    supplyingStoreChoices(props.stores, props.store.id, chosenSupplier())
  );

  const siteName = () => {
    const site = sites().find(each => each.id === props.store.siteId);
    return site
      ? siteLabel(site)
      : (props.store.siteName ?? String(props.store.siteId));
  };

  return (
    <StoreSectionCard
      title={t('label.store')}
      testId="store-general-card"
      error={errorOn('form')}
    >
      <Show
        when={draft()}
        fallback={
          <PropertyList>
            <Property label={t('label.name')} testId="store-general-name">
              <span dir="auto">{props.store.name}</span>
            </Property>
            <Property label={t('label.code')} testId="store-general-code">
              {props.store.code}
            </Property>
            <Property
              label={t('configure.store-records.site')}
              testId="store-general-site"
            >
              {siteName()}
            </Property>
            <Property label={t('label.mode')} testId="store-general-mode">
              {modeLabel(props.store.storeMode)}
            </Property>
            <Property
              label={t('configure.store-records.supplying-store')}
              testId="store-general-supplying-store"
            >
              <Show
                when={props.store.supplyingStoreId}
                fallback={<Unset>{t('label.none')}</Unset>}
              >
                {props.store.supplyingStoreCode
                  ? storeLabel({
                      code: props.store.supplyingStoreCode,
                      name: props.store.supplyingStoreName ?? '',
                    })
                  : (props.store.supplyingStoreName ?? '')}
              </Show>
            </Property>
            <Property label={t('label.status')} testId="store-general-status">
              <StoreStatusBadge isDisabled={props.store.isDisabled} />
            </Property>
          </PropertyList>
        }
      >
        {current => (
          <Stack>
            <StoreFields
              draft={current()}
              update={update}
              errorOn={errorOn}
              sites={sites()}
              supplyingStores={supplyingStores()}
              disabled={saving()}
            />
            <Stack gap="sm">
              <ToggleSwitch
                label={t('configure.store-records.disabled')}
                testId="store-disabled-toggle"
                variant="caution"
                disabled={saving()}
                checked={current().isDisabled}
                onChange={isDisabled => update({ isDisabled })}
              />
              <Text variant="bodySmall">
                {t('configure.store-records.disabled-help')}
              </Text>
            </Stack>
          </Stack>
        )}
      </Show>
      <HStack gap="sm" wrap>
        <LinkButton
          variant="ghost"
          size="small"
          href={storePath(
            props.storeId,
            `configure/customers-suppliers/${props.store.nameId}`
          )}
          data-testid="store-name-link"
        >
          {t('configure.store-records.name-link')}
        </LinkButton>
      </HStack>
    </StoreSectionCard>
  );
};
