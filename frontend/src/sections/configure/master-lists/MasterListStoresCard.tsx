import { createMemo, createResource, createSignal, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { Combobox } from '@/ui/elements/selectors/Combobox';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getCellDefinition } from '@/ui/elements/table/tableHelpers';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { HStack } from '@/ui/layout/Stack/HStack';
import { TrashIcon } from '@/ui/icons';
import {
  CentralMasterListNameJoins,
  DeleteCentralMasterListNameJoin,
  InsertCentralMasterListNameJoin,
  MasterListStoreOptions,
} from './masterLists.generated';
import {
  deleteJoinOutcome,
  insertJoinInput,
  insertJoinOutcome,
  storesToOffer,
  type JoinField,
  type MasterListNameJoin,
  type StoreOption,
} from './masterListContents';
import { createFieldErrors } from './fieldErrors';

/*
 * The stores a master list is joined to — each store sees the items on the
 * lists joined to it. Join store picks from the stores not joined yet;
 * Remove takes the list away from one store, after a confirmation. A join to
 * a name that is not a store (made in legacy mSupply) is listed, marked, and
 * can be removed, but is never offered. Each change is saved at once.
 *
 * Both lists load whole: a site has tens of stores, not thousands.
 */
export const MasterListStoresCard = (props: {
  storeId: string;
  masterListId: string;
  /** A join was added or removed: the page reloads the list's counts. */
  onChanged: () => void;
}) => {
  const [busy, setBusy] = createSignal(false);
  const [removing, setRemoving] = createSignal<
    MasterListNameJoin | undefined
  >();
  const errors = createFieldErrors<JoinField>();

  const [joinsData, { refetch }] = createResource(
    () => ({ storeId: props.storeId, masterListId: props.masterListId }),
    async variables => {
      const result = await graphqlFetch(CentralMasterListNameJoins, variables);
      return result.kind === 'success'
        ? result.data.centralServer.masterList.masterListNameJoins
        : undefined;
    }
  );
  const [storesData] = createResource(
    () => props.storeId,
    async storeId => {
      const result = await graphqlFetch(MasterListStoreOptions, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores
        : undefined;
    }
  );
  // Non-suspending: both refetch under an open page.
  const joins = () => gated(joinsData)?.nodes ?? [];
  const offered = createMemo(() =>
    storesToOffer(gated(storesData)?.nodes ?? [], joins())
  );

  const join = async (store: StoreOption | null) => {
    if (!store || busy()) return;
    setBusy(true);
    errors.clear();
    const saved = errors.show(
      insertJoinOutcome(
        await graphqlFetch(InsertCentralMasterListNameJoin, {
          storeId: props.storeId,
          input: insertJoinInput(
            generateUUID(),
            props.masterListId,
            store.nameId
          ),
        })
      )
    );
    setBusy(false);
    if (saved) {
      void refetch();
      props.onChanged();
    }
  };

  const removeJoin = async (target: MasterListNameJoin) => {
    setRemoving(undefined);
    setBusy(true);
    errors.clear();
    const saved = errors.show(
      deleteJoinOutcome(
        await graphqlFetch(DeleteCentralMasterListNameJoin, {
          storeId: props.storeId,
          input: { id: target.id },
        })
      )
    );
    setBusy(false);
    if (saved) {
      void refetch();
      props.onChanged();
    }
  };

  const columns = createMemo((): Column<MasterListNameJoin, never>[] => [
    {
      c: { accessor: row => row.storeCode ?? row.nameCode, id: 'code' },
      header: () => t('label.code'),
      ...getCellDefinition('code'),
    },
    {
      c: { key: 'nameName' },
      header: () => t('label.name'),
      cell: ctx => (
        <HStack gap="sm" align="center">
          <span dir="auto">{ctx.row.original.nameName}</span>
          <Show when={!ctx.row.original.isStore}>
            <StatusBadge
              label={t('configure.master-lists.not-a-store')}
              tone="neutral"
              testId="master-list-join-not-store"
            />
          </Show>
        </HStack>
      ),
      ...getCellDefinition('name', { headerPosition: 'primary' }),
    },
    {
      c: { accessor: row => row.id, id: 'actions' },
      header: () => t('label.actions'),
      cell: ctx => (
        <IconButton
          icon={<TrashIcon />}
          size="small"
          variant="danger"
          label={t('configure.master-lists.remove-store', {
            store: ctx.row.original.nameName,
          })}
          data-testid="master-list-join-remove-button"
          disabled={busy()}
          onClick={() => setRemoving(ctx.row.original)}
        />
      ),
    },
  ]);

  return (
    <DetailCard
      title={t('stores')}
      subtitle={t('configure.master-lists.scope')}
      surface="panel"
      testId="master-list-stores-card"
      actions={
        <Combobox<StoreOption>
          label={t('configure.master-lists.join-store')}
          hideLabel
          placeholder={t('configure.master-lists.join-store')}
          size="small"
          width="long"
          inputTestId="master-list-join-store-input"
          errorTestId="master-list-join-store-error"
          disabled={busy()}
          loading={storesData.loading}
          value=""
          items={offered()}
          itemToString={store => `${store.code} ${store.name}`}
          itemToValue={store => store.id}
          error={errors.errorOn('store')}
          onChange={store => void join(store)}
        />
      }
    >
      <Show when={errors.errorOn('form')}>
        {message => (
          <Alert severity="error" testId="master-list-stores-error">
            {message()}
          </Alert>
        )}
      </Show>
      <DataTable
        columns={columns()}
        rows={joins()}
        rowKey={row => row.id}
        loading={joinsData.loading}
        minBodyRem={12}
        emptyMessage={t('configure.master-lists.no-stores')}
      />
      <ConfirmDialog
        open={removing() !== undefined}
        title={t('configure.master-lists.remove-store-title')}
        message={t('configure.master-lists.remove-store-message', {
          store: removing()?.nameName ?? '',
        })}
        confirmLabel={t('label.remove')}
        confirmVariant="danger"
        onClose={() => setRemoving(undefined)}
        onConfirm={() => {
          const target = removing();
          if (target) void removeJoin(target);
        }}
      />
    </DetailCard>
  );
};
