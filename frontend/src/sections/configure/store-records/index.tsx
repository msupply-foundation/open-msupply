import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { storePath } from '@/nav/storeRelativePath';
import { useUrlQueryState } from '@/list/urlQueryState';
import { Button } from '@/ui/elements/buttons/Button';
import { SearchField } from '@/ui/elements/inputs/SearchField';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getTextCell,
} from '@/ui/elements/table/tableHelpers';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { CentralStores } from './storeRecords.generated';
import { filterStores, type CentralStore } from './storeEditor';
import { modeLabel, StoreStatusBadge } from './StoreFields';
import { AddStoreDialog } from './AddStoreDialog';
import { storeGeneralPath } from '../store-pages/storeQuery';

/*
 * Configure › Store › Stores (#3326) — every store on this central server,
 * disabled ones too, by code: its code, name, site, mode, supplying store and
 * whether it is disabled. Search narrows the list in the client (a server has
 * tens of stores, loaded whole). Add store opens a small dialog, then the new
 * store's page; a row opens its page (`store-records/:id`), where its details
 * and its legacy store preferences are edited. A store is never deleted, only
 * disabled.
 *
 * Not Store properties (the facility register, `configure/stores`), which
 * edits each store's facility properties on any central server.
 */

interface ListState {
  search: string;
}

const StoreRecordsPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<ListState>({ search: '' });
  const [adding, setAdding] = createSignal(false);

  const [data] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralStores, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores.nodes
        : undefined;
    }
  );
  // Non-suspending: the dialog reads the same list while open.
  const stores = () => gated(data) ?? [];
  const rows = createMemo(() => filterStores(stores(), query().search));

  const recordPath = (id: string) =>
    storePath(params.storeId, storeGeneralPath(id, params.storeId));

  const openAdd = () => setAdding(true);
  createAddAction({
    name: 'configure.store-records.add-store',
    run: openAdd,
  });

  // A memo: the table memoises on the columns array's reference.
  const columns = createMemo((): Column<CentralStore, never>[] => [
    {
      c: { key: 'code' },
      header: () => t('label.code'),
      ...getCellDefinition('code'),
    },
    {
      c: { key: 'name' },
      header: () => t('label.name'),
      ...getCellDefinition('name', { headerPosition: 'primary' }),
    },
    {
      c: { accessor: row => row.siteName ?? String(row.siteId), id: 'site' },
      header: () => t('configure.store-records.site'),
      ...getTextCell(),
    },
    {
      c: { accessor: row => modeLabel(row.storeMode), id: 'mode' },
      header: () => t('label.mode'),
      ...getTextCell(),
    },
    {
      c: {
        accessor: row => row.supplyingStoreName ?? '',
        id: 'supplyingStore',
      },
      header: () => t('configure.store-records.supplying-store'),
      ...getTextCell(),
    },
    {
      c: { accessor: row => row.isDisabled, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => (
        <StoreStatusBadge isDisabled={ctx.row.original.isDisabled} />
      ),
    },
  ]);

  return (
    <ConfigurePageFrame
      title={t('stores')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-store-button"
          onClick={openAdd}
        >
          {t('configure.store-records.add-store')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={row => row.id}
        loading={data.loading}
        filters={
          <SearchField
            label={t('store.search')}
            placeholder={t('store.search')}
            data-testid="store-search-input"
            debounceMs={0}
            value={query().search}
            onSearch={search => setQuery({ search })}
          />
        }
        onRowClick={row => navigate(recordPath(row.id))}
        rowHref={row => recordPath(row.id)}
        emptyMessage={
          query().search.trim()
            ? t('configure.store-records.no-match')
            : t('configure.store-records.empty')
        }
      />
      <Show when={adding()}>
        <AddStoreDialog
          storeId={params.storeId}
          stores={stores()}
          onClose={() => setAdding(false)}
          onSaved={id => {
            setAdding(false);
            navigate(recordPath(id));
          }}
        />
      </Show>
    </ConfigurePageFrame>
  );
};

export default StoreRecordsPage;
