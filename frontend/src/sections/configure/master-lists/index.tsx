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
import { Select } from '@/ui/elements/selectors/Select';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getFlagCell,
  getNumberCell,
} from '@/ui/elements/table/tableHelpers';
import { HStack } from '@/ui/layout/Stack/HStack';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralMasterLists } from './masterLists.generated';
import {
  listFilter,
  type MasterList,
  type StatusFilter,
} from './masterListEditor';
import { AddMasterListDialog } from './AddMasterListDialog';

/*
 * Configure › Master data › Master lists (#3326) — every master list on this
 * server, inactive ones too: its code, name, how many items are on it and how
 * many stores it is joined to. Search by name or code, narrow to active or
 * inactive. Add opens a small dialog (name, code, description), then the new
 * list's page; a row opens its page (`master-lists/:id`), where its details,
 * items and stores are edited. A list is never deleted, only made inactive.
 *
 * Not the store's own Catalogue › Master lists (sections/master-lists), which
 * shows only the lists visible in the store and edits nothing.
 *
 * A site has tens of lists, not thousands: the server filters (search and
 * status) and returns them all, by name.
 */

interface ListState {
  search: string;
  status: StatusFilter;
}

const STATUS_FILTERS: StatusFilter[] = ['all', 'active', 'inactive'];
const isStatusFilter = (value: string): value is StatusFilter =>
  STATUS_FILTERS.some(status => status === value);

const MasterListsPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<ListState>({
    search: '',
    status: 'all',
  });
  const [adding, setAdding] = createSignal(false);

  const [data] = createResource(
    () => ({
      storeId: params.storeId,
      filter: listFilter(query().search, query().status),
    }),
    async variables => {
      const result = await graphqlFetch(CentralMasterLists, variables);
      return result.kind === 'success'
        ? result.data.centralServer.masterList.masterLists
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind its filters as they change.
  const rows = () => gated(data)?.nodes ?? [];

  const recordPath = (id: string) =>
    storePath(params.storeId, `configure/master-lists/${id}`);

  const openAdd = () => setAdding(true);
  createAddAction({ name: 'configure.master-lists.add', run: openAdd });

  // A memo: the table memoises on the columns array's reference.
  const columns = createMemo((): Column<MasterList, never>[] => [
    {
      c: { key: 'code' },
      header: () => t('label.code'),
      ...getCellDefinition('code'),
    },
    {
      c: { key: 'name' },
      header: () => t('label.name'),
      cell: ctx => (
        <HStack gap="sm" align="center">
          <span dir="auto">{ctx.row.original.name}</span>
          <Show when={ctx.row.original.isProgram}>
            <StatusBadge
              label={t('label.program')}
              tone="info"
              testId="master-list-program-badge"
            />
          </Show>
        </HStack>
      ),
      ...getCellDefinition('name', { headerPosition: 'primary' }),
    },
    {
      c: { key: 'lineCount' },
      header: () => t('items'),
      ...getNumberCell(),
    },
    {
      c: { key: 'nameCount' },
      header: () => t('stores'),
      ...getNumberCell(),
    },
    {
      c: { key: 'isDefaultPriceList' },
      header: () => t('configure.master-lists.default-price-list'),
      ...getFlagCell(t('configure.master-lists.default-price-list')),
    },
    {
      c: { accessor: row => row.isActive, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <ActiveStatusBadge isActive={ctx.row.original.isActive} />,
    },
  ]);

  return (
    <ConfigurePageFrame
      title={t('master-lists')}
      scope={t('configure.master-lists.scope')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-master-list-button"
          onClick={openAdd}
        >
          {t('configure.master-lists.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={row => row.id}
        loading={data.loading}
        filters={
          <HStack gap="md" align="center" wrap>
            <SearchField
              label={t('placeholder.search-by-name-or-code')}
              placeholder={t('placeholder.search-by-name-or-code')}
              data-testid="master-list-search-input"
              value={query().search}
              onSearch={search => setQuery({ ...query(), search })}
            />
            <Select
              label={t('label.status')}
              size="small"
              width="short"
              testId="master-list-status-filter"
              options={[
                { value: 'all', label: t('label.all') },
                { value: 'active', label: t('label.active') },
                { value: 'inactive', label: t('label.inactive') },
              ]}
              value={query().status}
              onValueChange={value =>
                setQuery({
                  ...query(),
                  status: isStatusFilter(value) ? value : 'all',
                })
              }
            />
          </HStack>
        }
        onRowClick={row => navigate(recordPath(row.id))}
        rowHref={row => recordPath(row.id)}
        emptyMessage={t('configure.master-lists.empty')}
      />
      <Show when={adding()}>
        <AddMasterListDialog
          storeId={params.storeId}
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

export default MasterListsPage;
