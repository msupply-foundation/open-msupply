import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { useUrlQueryState } from '@/list/urlQueryState';
import { initialPageSize, rememberPageSize } from '@/list/pageSize';
import { Button } from '@/ui/elements/buttons/Button';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { SearchField } from '@/ui/elements/inputs/SearchField';
import { Select } from '@/ui/elements/selectors/Select';
import {
  DataTable,
  type Column,
  type SortState,
} from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getNumberCell,
} from '@/ui/elements/table/tableHelpers';
import { getChipListCell } from '@/ui/elements/table/ChipListCell';
import { HStack } from '@/ui/layout/Stack/HStack';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { CentralNames } from './customersSuppliers.generated';
import {
  DEFAULT_LIST_STATE,
  listVariables,
  marksOf,
  NAME_ROLES,
  roleFilterOf,
  rolesOf,
  ROLE_LABEL_KEYS,
  type NameRow,
  type NameSortKey,
  type NamesListState,
  type RoleFilter,
} from './nameEditor';
import { ROLE_PLURAL_KEYS, MarkBadges } from './nameLabels';
import { AddNameDialog } from './AddNameDialog';

/*
 * Configure › Master data › Customers & suppliers (#3326) — every name the
 * stores trade with, on one page: customers, suppliers, manufacturers and
 * donors are one kind of record whose roles combine. Show narrows it to one
 * role; the search matches code or name. Paged, searched and sorted on the
 * server (a site has thousands). Stores' own names are listed too, marked as
 * stores. Add opens a small dialog, then the new record.
 *
 * Reached only on a central server that owns its central data, by a user with
 * EDIT_CENTRAL_DATA here (the registry's gate); the server checks it again.
 */
const CustomersSuppliersPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<NamesListState>({
    ...DEFAULT_LIST_STATE,
    first: initialPageSize(),
  });
  const role = (): RoleFilter => roleFilterOf(query().role);
  const [adding, setAdding] = createSignal(false);

  const variables = createMemo(() =>
    listVariables(params.storeId, { ...query(), role: role() })
  );
  const [data] = createResource(
    () => JSON.stringify(variables()),
    async serialised => {
      const result = await graphqlFetch(
        CentralNames,
        JSON.parse(serialised) as ReturnType<typeof variables>
      );
      return result.kind === 'success'
        ? result.data.centralServer.name.names
        : undefined;
    }
  );
  // Non-suspending: the list refetches on every search, filter and page.
  const rows = () => gated(data)?.nodes ?? [];
  const total = () => gated(data)?.totalCount ?? 0;

  const recordPath = (id: string) =>
    `/${params.storeId}/configure/customers-suppliers/${id}`;

  const openAdd = () => setAdding(true);
  createAddAction({
    name: 'configure.customers-suppliers.add',
    run: openAdd,
  });

  const sort = (): SortState<NameSortKey> => query().sort;
  const onSort = (key: NameSortKey, desc: boolean) =>
    setQuery({ ...query(), sort: { key, desc }, offset: 0 });

  const columns = (): Column<NameRow, NameSortKey>[] => [
    {
      c: { key: 'code' },
      sortKey: 'code',
      header: () => t('label.code'),
      ...getCellDefinition('code'),
    },
    {
      c: { key: 'name' },
      sortKey: 'name',
      header: () => t('label.name'),
      ...getCellDefinition('name', { headerPosition: 'primary', wrapLines: 2 }),
    },
    {
      c: {
        accessor: row => rolesOf(row).map(r => t(ROLE_LABEL_KEYS[r])),
        id: 'roles',
      },
      header: () => t('configure.customers-suppliers.roles'),
      ...getChipListCell(),
    },
    {
      c: { key: 'storeCount' },
      header: () => t('configure.customers-suppliers.stores-column'),
      ...getNumberCell(),
    },
    {
      c: { accessor: row => marksOf(row).join(' '), id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <MarkBadges marks={marksOf(ctx.row.original)} />,
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('configure.page.customers-suppliers')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-name-button"
          onClick={openAdd}
        >
          {t('configure.customers-suppliers.add')}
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
              data-testid="name-search-input"
              value={query().search}
              onSearch={search => setQuery({ ...query(), search, offset: 0 })}
            />
            <Select
              label={t('configure.customers-suppliers.show')}
              size="small"
              width="short"
              testId="name-role-filter"
              options={[
                { value: 'all', label: t('label.all') },
                ...NAME_ROLES.map(r => ({
                  value: r,
                  label: t(ROLE_PLURAL_KEYS[r]),
                })),
              ]}
              value={role()}
              onValueChange={value =>
                setQuery({ ...query(), role: roleFilterOf(value), offset: 0 })
              }
            />
            <Checkbox
              label={t('configure.customers-suppliers.show-deleted')}
              testId="name-show-deleted"
              checked={query().showDeleted}
              onChange={showDeleted =>
                setQuery({ ...query(), showDeleted, offset: 0 })
              }
            />
          </HStack>
        }
        sort={sort()}
        onSort={onSort}
        onRowClick={row => navigate(recordPath(row.id))}
        rowHref={row => recordPath(row.id)}
        emptyMessage={t('configure.customers-suppliers.empty')}
        pagination={{
          offset: query().offset,
          pageSize: query().first,
          total: total(),
          onOffsetChange: offset => setQuery({ ...query(), offset }),
          onPageSizeChange: first => {
            rememberPageSize(first);
            setQuery({ ...query(), first, offset: 0 });
          },
        }}
      />
      <Show when={adding()}>
        <AddNameDialog
          storeId={params.storeId}
          role={role()}
          onClose={() => setAdding(false)}
          onAdded={id => {
            setAdding(false);
            navigate(recordPath(id));
          }}
        />
      </Show>
    </ConfigurePageFrame>
  );
};

export default CustomersSuppliersPage;
