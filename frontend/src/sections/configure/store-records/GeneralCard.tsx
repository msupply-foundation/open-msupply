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
  storePropertiesPath,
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
import { EditableCard } from './EditableCard';

/*
 * The store page's General panel: the store's name, code, site, mode, the
 * store that supplies it, and whether it is disabled — edited in place, saved
 * on Save. Links to the store's facility properties (Store properties) and to
 * its name record (address, phone and so on), which are edited there.
 */
export const GeneralCard = (props: {
  /** The store the admin is signed in to: it authorises the save. */
  storeId: string;
  store: CentralStore;
  /** Every store, for the supplying-store picker. */
  stores: CentralStore[];
  onSaved: (store: CentralStore) => void;
}) => {
  const sites = createSites();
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

  const chosenSupplier = createMemo(() => draft()?.supplyingStoreId ?? null);
  const supplyingStores = createMemo(() =>
    supplyingStoreChoices(props.stores, props.store.id, chosenSupplier())
  );

  const edit = () => {
    setError(undefined);
    setDraft(draftFromStore(props.store));
  };
  const cancel = () => {
    setError(undefined);
    setDraft(undefined);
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

  const save = async () => {
    const current = draft();
    if (saving() || !current || !canSaveStore(current)) return;
    setSaving(true);
    setError(undefined);
    const result = await graphqlFetch(UpdateCentralStore, {
      storeId: props.storeId,
      input: updateInput(props.store, current),
    });
    setSaving(false);
    const saved = savedStore(result);
    if (saved) props.onSaved(saved);
    show(updateStoreOutcome(result));
  };

  const canSave = () => {
    const current = draft();
    return (
      !!current && canSaveStore(current) && storeChanged(props.store, current)
    );
  };

  const siteName = () => {
    const site = sites().find(each => each.id === props.store.siteId);
    return site
      ? siteLabel(site)
      : (props.store.siteName ?? String(props.store.siteId));
  };

  return (
    <EditableCard
      title={t('label.general')}
      testId="store-general-card"
      editing={draft() !== undefined}
      saving={saving()}
      canSave={canSave()}
      error={errorOn('form')}
      onEdit={edit}
      onCancel={cancel}
      onSave={() => void save()}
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
          href={storePath(props.storeId, storePropertiesPath(props.store.code))}
          data-testid="store-properties-link"
        >
          {t('configure.store-records.properties-link')}
        </LinkButton>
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
    </EditableCard>
  );
};
