import { createSignal, For, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Button } from '@/ui/elements/buttons/Button';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { Select } from '@/ui/elements/selectors/Select';
import { Table } from '@/ui/elements/table/Table';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { EditIcon, PlusCircleIcon, TrashIcon } from '@/ui/icons';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import {
  DeleteCentralItemStoreJoin,
  InsertCentralItemStoreJoin,
  UpdateCentralItemStoreJoin,
} from './itemLinks.generated';
import {
  canSaveStoreJoin,
  deleteStoreJoinOutcome,
  insertStoreJoinOutcome,
  newStoreJoinDraft,
  storeJoinDraft,
  storeJoinInsertInput,
  storeJoinUpdateInput,
  storesWithoutSettings,
  updateStoreJoinOutcome,
  type ItemStoreJoin,
  type StoreJoinDraft,
  type StoreJoinField,
  type StoreOption,
} from './itemLinksEditor';
import { createCardError, ItemCard } from './ItemCard';

const STORE_JOIN_FIELDS: StoreJoinField[] = [
  'storeId',
  'defaultSellPricePerPack',
];

const storeLabel = (join: ItemStoreJoin): string =>
  join.storeName ?? join.storeCode ?? join.storeId;

/*
 * Each store's own settings for the item — its default sell price per pack,
 * margin and whether its orders ignore the item. Added for a store, changed
 * or removed one store at a time, each in a short dialog saved when the user
 * confirms. Removing asks first: it removes them on the store's site too.
 *
 * The store's default location is shown but not set here: picking one needs
 * that store's locations, which this pass has no query for.
 */
export const StoreSettingsCard = (props: {
  storeId: string;
  itemId: string;
  joins: ItemStoreJoin[];
  loading: boolean;
  stores: StoreOption[];
  /** No other card is being edited. */
  canEdit: boolean;
  onSaved: () => void;
}) => {
  // undefined = closed; null = adding; a join = changing that one.
  const [editing, setEditing] = createSignal<ItemStoreJoin | null>();
  const [removing, setRemoving] = createSignal<ItemStoreJoin>();
  const removeErrors = createCardError<never>([]);
  const removingLabel = () => {
    const join = removing();
    return join ? storeLabel(join) : '';
  };

  const confirmRemove = async (join: ItemStoreJoin) => {
    setRemoving(undefined);
    removeErrors.clear();
    const saved = removeErrors.show(
      deleteStoreJoinOutcome(
        await graphqlFetch(DeleteCentralItemStoreJoin, {
          storeId: props.storeId,
          id: join.id,
        })
      )
    );
    if (saved) props.onSaved();
  };

  return (
    <ItemCard
      title={t('configure.items.store-settings')}
      testId="item-store-settings-card"
      canEdit={false}
      onEdit={() => {}}
      actions={
        <Show when={props.canEdit}>
          <Button
            variant="ghost"
            size="small"
            icon={<PlusCircleIcon />}
            data-testid="item-store-settings-add"
            onClick={() => setEditing(null)}
          >
            {t('configure.items.add-store-settings')}
          </Button>
        </Show>
      }
    >
      <Show when={removeErrors.errorOn('form')}>
        {message => (
          <Alert severity="error" testId="item-store-settings-remove-error">
            {message()}
          </Alert>
        )}
      </Show>
      <Show
        when={props.joins.length > 0}
        fallback={
          <Show when={!props.loading} fallback={<Spinner />}>
            <Text variant="bodySmall">
              {t('configure.items.no-store-settings')}
            </Text>
          </Show>
        }
      >
        <Table label={t('configure.items.store-settings')}>
          <thead>
            <tr>
              <th>{t('label.store')}</th>
              <th data-numeric>{t('configure.items.sell-price-per-pack')}</th>
              <th data-numeric>{t('label.margin')}</th>
              <th>{t('label.ignore-for-orders')}</th>
              <th>{t('configure.items.default-location')}</th>
              <th>{t('label.actions')}</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.joins}>
              {join => (
                <tr data-testid={`item-store-settings-${join.storeId}`}>
                  <td>{storeLabel(join)}</td>
                  <td data-numeric>{join.defaultSellPricePerPack}</td>
                  <td data-numeric>{join.margin}</td>
                  <td>
                    {join.ignoreForOrders ? t('common.yes') : t('common.no')}
                  </td>
                  <td>{join.defaultLocationCode ?? ''}</td>
                  <td>
                    <Show when={props.canEdit}>
                      <IconButton
                        icon={<EditIcon />}
                        label={t('configure.items.edit-store-settings')}
                        size="small"
                        data-testid={`item-store-settings-edit-${join.storeId}`}
                        onClick={() => setEditing(join)}
                      />
                      <IconButton
                        icon={<TrashIcon />}
                        label={t('configure.items.remove-store-settings')}
                        variant="danger"
                        size="small"
                        data-testid={`item-store-settings-remove-${join.storeId}`}
                        onClick={() => setRemoving(join)}
                      />
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </Table>
      </Show>
      <Show when={editing() !== undefined}>
        <StoreSettingsDialog
          storeId={props.storeId}
          itemId={props.itemId}
          join={editing() ?? undefined}
          stores={storesWithoutSettings(props.stores, props.joins)}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            props.onSaved();
          }}
        />
      </Show>
      <ConfirmDialog
        open={removing() !== undefined}
        title={t('configure.items.remove-store-settings')}
        message={t('configure.items.remove-store-settings-confirm', {
          store: removingLabel(),
        })}
        confirmLabel={t('configure.items.remove')}
        confirmVariant="danger"
        onClose={() => setRemoving(undefined)}
        onConfirm={() => {
          const join = removing();
          if (join) void confirmRemove(join);
        }}
      />
    </ItemCard>
  );
};

const StoreSettingsDialog = (props: {
  storeId: string;
  itemId: string;
  /** The settings being changed; absent to add them for a store. */
  join?: ItemStoreJoin;
  /** The stores with no settings for the item yet (the add picker). */
  stores: StoreOption[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [draft, setDraft] = createSignal<StoreJoinDraft>(
    untrack(() =>
      props.join ? storeJoinDraft(props.join) : newStoreJoinDraft()
    )
  );
  const [saving, setSaving] = createSignal(false);
  const errors = createCardError(STORE_JOIN_FIELDS);
  const update = (patch: Partial<StoreJoinDraft>) => {
    setDraft({ ...draft(), ...patch });
    errors.touched(Object.keys(patch));
  };

  const save = async () => {
    if (saving() || !canSaveStoreJoin(draft())) return;
    setSaving(true);
    errors.clear();
    const join = props.join;
    const outcome = join
      ? updateStoreJoinOutcome(
          await graphqlFetch(UpdateCentralItemStoreJoin, {
            storeId: props.storeId,
            input: storeJoinUpdateInput(join, draft()),
          })
        )
      : insertStoreJoinOutcome(
          await graphqlFetch(InsertCentralItemStoreJoin, {
            storeId: props.storeId,
            input: storeJoinInsertInput(generateUUID(), props.itemId, draft()),
          })
        );
    setSaving(false);
    if (errors.show(outcome)) props.onSaved();
  };

  return (
    <RecordEditDialog
      title={
        props.join
          ? t('configure.items.edit-store-settings')
          : t('configure.items.add-store-settings')
      }
      testId="item-store-settings-modal"
      saving={saving()}
      canSave={canSaveStoreJoin(draft())}
      error={errors.errorOn('form')}
      errorTestId="item-store-settings-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.store')} required>
        <Show
          when={props.join}
          fallback={
            <Select
              label={t('label.store')}
              hideLabel
              required
              testId="item-store-settings-store-select"
              disabled={saving()}
              value={draft().storeId ?? ''}
              options={props.stores.map(store => ({
                value: store.id,
                label: `${store.code} · ${store.name}`,
              }))}
              error={errors.errorOn('storeId')}
              onValueChange={storeId => update({ storeId: storeId || null })}
            />
          }
        >
          {join => (
            <>
              <span>{storeLabel(join())}</span>
              <Show when={errors.errorOn('storeId')}>
                {message => (
                  <Alert severity="error" appearance="line">
                    {message()}
                  </Alert>
                )}
              </Show>
            </>
          )}
        </Show>
      </FieldRow>
      <FieldRow label={t('configure.items.sell-price-per-pack')}>
        <NumberField
          label={t('configure.items.sell-price-per-pack')}
          hideLabel
          data-testid="item-store-settings-price-input"
          errorTestId="item-store-settings-price-error"
          disabled={saving()}
          decimalLimit={2}
          value={draft().defaultSellPricePerPack}
          error={errors.errorOn('defaultSellPricePerPack')}
          onChange={defaultSellPricePerPack =>
            update({ defaultSellPricePerPack })
          }
        />
      </FieldRow>
      <FieldRow label={t('label.margin')}>
        <NumberField
          label={t('label.margin')}
          hideLabel
          data-testid="item-store-settings-margin-input"
          disabled={saving()}
          decimalLimit={2}
          value={draft().margin}
          onChange={margin => update({ margin })}
        />
      </FieldRow>
      <Checkbox
        label={t('label.ignore-for-orders')}
        testId="item-store-settings-ignore-checkbox"
        disabled={saving()}
        checked={draft().ignoreForOrders}
        onChange={ignoreForOrders => update({ ignoreForOrders })}
      />
      <Show when={props.join?.defaultLocationCode}>
        {code => (
          <FieldRow label={t('configure.items.default-location')} readOnly>
            <Stack gap="sm">
              <span>{code()}</span>
              <Text variant="bodySmall">
                {t('configure.items.default-location-help')}
              </Text>
            </Stack>
          </FieldRow>
        )}
      </Show>
    </RecordEditDialog>
  );
};
