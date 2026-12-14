import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { useUrlQueryState } from '@/list/urlQueryState';
import { initialPageSize, rememberPageSize } from '@/list/pageSize';
import { Button } from '@/ui/elements/buttons/Button';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import {
  FilterBar,
  FilterCombobox,
  FilterSelect,
  FilterTextInput,
  constructFilters,
} from '@/ui/elements/selectors/FilterBar';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralUsers, CentralUserStoreOptions } from './users.generated';
import {
  buildVariables,
  DEFAULT_STATE,
  isActiveFor,
  PAGE_SIZE_OPTIONS,
  statusChoice,
  storesSummary,
  userPath,
  type StatusChoice,
  type UserRow,
  type UsersFilter,
  type UsersListState,
  type UsersSortKey,
} from './usersList';
import { userDisplayName } from './userEditor';
import { AddUserDialog } from './AddUserDialog';

/*
 * Configure › Access › Users (#3326) — everyone who can log in to this
 * central server's stores, active and inactive. Paged, searched (username or
 * name), filtered (active or not, a store) and sorted on the server, since a
 * site can have hundreds. Add user opens a dialog, then the new user's page;
 * a row opens that user's page (details, stores, permissions per store).
 *
 * Reached only on a central server that owns its data, by a server admin
 * (the registry's gate); the server checks it again.
 */
const UsersPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<UsersListState>({
    ...DEFAULT_STATE,
    first: initialPageSize(),
  });
  const [adding, setAdding] = createSignal(false);

  const variables = createMemo(() => buildVariables(params.storeId, query()));
  const [data] = createResource(variables, async vars => {
    const result = await graphqlFetch(CentralUsers, vars);
    return result.kind === 'success'
      ? result.data.centralServer.user.users
      : undefined;
  });
  // Non-suspending: the previous page stays while the next one loads.
  const rows = () => gated(data)?.nodes ?? [];
  const total = () => gated(data)?.totalCount ?? 0;

  // Every store, for the Store filter.
  const [storeData] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralUserStoreOptions, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores.nodes
        : undefined;
    }
  );
  const stores = () => gated(storeData) ?? [];

  const openAdd = () => setAdding(true);
  createAddAction({ name: 'configure.users.add', run: openAdd });

  const setFilter = (filter: UsersFilter) =>
    setQuery({ ...query(), filter, offset: 0 });

  // Built once: the controls read the filter and the stores through
  // accessors, so a chip never remounts while the user types in it.
  const filters = constructFilters<UsersFilter>({
    search: {
      label: () => t('configure.users.search'),
      render: props => (
        <FilterTextInput
          label={t('configure.users.search')}
          placeholder={t('configure.users.search-placeholder')}
          testId={props.testId}
          value={props.filter().search ?? ''}
          onInput={value =>
            props.setPartialFilter({ search: value ? value : null })
          }
        />
      ),
    },
    isActive: {
      label: () => t('label.status'),
      render: props => (
        <FilterSelect<Exclude<StatusChoice, ''>>
          label={t('label.status')}
          testId={props.testId}
          value={statusChoice(props.filter().isActive)}
          options={[
            { value: 'active', label: t('label.active') },
            { value: 'inactive', label: t('label.inactive') },
          ]}
          onChange={choice =>
            props.setPartialFilter({ isActive: isActiveFor(choice) })
          }
        />
      ),
    },
    storeId: {
      label: () => t('label.store'),
      render: props => (
        <FilterCombobox
          label={t('label.store')}
          testId={props.testId}
          focusTarget={props.focusTarget}
          items={stores()}
          value={props.filter().storeId ?? undefined}
          itemToString={store => `${store.name} (${store.code})`}
          itemToValue={store => store.id}
          onChange={store =>
            props.setPartialFilter({ storeId: store?.id ?? null })
          }
        />
      ),
    },
  });

  const columns = (): Column<UserRow, UsersSortKey>[] => [
    {
      c: { key: 'username' },
      sortKey: 'username',
      header: () => t('configure.users.username'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { accessor: row => userDisplayName(row), id: 'name' },
      sortKey: 'name',
      header: () => t('label.name'),
    },
    {
      c: { accessor: row => row.stores.length, id: 'stores' },
      header: () => t('configure.users.stores'),
      cell: ctx => {
        const summary = () => storesSummary(ctx.row.original.stores);
        return (
          <Show
            when={summary().names.length > 0}
            fallback={t('configure.users.no-stores')}
          >
            {summary().more > 0
              ? t('configure.users.stores-and-more', {
                  stores: summary().names.join(', '),
                  count: summary().more,
                })
              : summary().names.join(', ')}
          </Show>
        );
      },
    },
    {
      c: { accessor: row => row.isActive, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <ActiveStatusBadge isActive={ctx.row.original.isActive} />,
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('configure.page.users')}
      scope={t('configure.users.scope')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-user-button"
          onClick={openAdd}
        >
          {t('configure.users.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={row => row.id}
        loading={data.loading}
        filters={
          <FilterBar
            filters={filters}
            filter={query().filter}
            onChange={setFilter}
          />
        }
        sort={{ key: query().sort.key, desc: query().sort.desc ?? false }}
        onSort={(key, desc) =>
          setQuery({ ...query(), sort: { key, desc }, offset: 0 })
        }
        onRowClick={row => navigate(userPath(params.storeId, row.id))}
        rowHref={row => userPath(params.storeId, row.id)}
        emptyMessage={t('configure.users.empty')}
        pagination={{
          offset: query().offset,
          pageSize: query().first,
          total: total(),
          pageSizes: [...PAGE_SIZE_OPTIONS],
          onOffsetChange: offset => setQuery({ ...query(), offset }),
          onPageSizeChange: first => {
            rememberPageSize(first);
            setQuery({ ...query(), first, offset: 0 });
          },
        }}
      />
      <Show when={adding()}>
        <AddUserDialog
          storeId={params.storeId}
          onClose={() => setAdding(false)}
          onSaved={id => {
            setAdding(false);
            navigate(userPath(params.storeId, id));
          }}
        />
      </Show>
    </ConfigurePageFrame>
  );
};

export default UsersPage;
