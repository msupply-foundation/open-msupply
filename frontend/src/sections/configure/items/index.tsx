import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { useUrlQueryState } from '@/list/urlQueryState';
import {
  DEFAULT_PAGE_SIZE,
  initialPageSize,
  rememberPageSize,
} from '@/list/pageSize';
import { Button } from '@/ui/elements/buttons/Button';
import {
  DataTable,
  type Column,
  type SortState,
} from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getTextCell,
} from '@/ui/elements/table/tableHelpers';
import {
  constructFilters,
  FilterBar,
  FilterSelect,
  FilterTextInput,
} from '@/ui/elements/selectors/FilterBar';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralItems } from './items.generated';
import {
  ITEM_TYPE_LABEL,
  ITEM_TYPES,
  listVariables,
  type ItemListRow,
  type ItemsListFilter,
  type ItemsListState,
  type ItemsSortKey,
} from './itemEditor';
import { AddItemDialog } from './AddItemDialog';

/*
 * Configure › Master data › Items (#3326) — every item on the central server,
 * active and inactive, not narrowed to what a store sees. Paged, searched and
 * sorted on the server (a central server holds thousands). Add item opens a
 * short dialog, then the new item's page; a row opens its page, where each
 * group of its fields is edited in place.
 *
 * Reached only on a central server that owns its central data, by a user with
 * EDIT_CENTRAL_DATA here (the registry's gate); the server checks it again.
 */

// The code-or-name chip is seeded present (null = added but empty), so the
// search is there on arrival — as Catalogue › Items does.
const DEFAULT_STATE: ItemsListState = {
  filter: { codeOrName: null },
  sort: { key: 'code', desc: false },
  offset: 0,
  first: DEFAULT_PAGE_SIZE,
};

// A module const: the chips' identities never churn (FilterBar's <For>).
const FILTERS = constructFilters<ItemsListFilter>({
  codeOrName: {
    label: () => t('label.code-or-name'),
    render: props => (
      <FilterTextInput
        label={t('label.code-or-name')}
        placeholder={t('placeholder.search')}
        testId={props.testId}
        value={props.filter().codeOrName ?? ''}
        onInput={value => props.setPartialFilter({ codeOrName: value || null })}
      />
    ),
  },
  type: {
    label: () => t('label.type'),
    render: props => (
      <FilterSelect
        label={t('label.type')}
        testId={props.testId}
        value={props.filter().type ?? ''}
        options={[
          { value: '', label: t('label.any') },
          ...ITEM_TYPES.map(type => ({
            value: type,
            label: t(ITEM_TYPE_LABEL[type]),
          })),
        ]}
        onChange={value =>
          props.setPartialFilter({
            type: ITEM_TYPES.find(type => type === value) ?? null,
          })
        }
      />
    ),
  },
  status: {
    label: () => t('label.status'),
    render: props => (
      <FilterSelect
        label={t('label.status')}
        testId={props.testId}
        value={props.filter().status ?? ''}
        options={[
          { value: '', label: t('label.any') },
          { value: 'active', label: t('label.active') },
          { value: 'inactive', label: t('label.inactive') },
        ]}
        onChange={value =>
          props.setPartialFilter({
            status: value === 'active' || value === 'inactive' ? value : null,
          })
        }
      />
    ),
  },
});

const ItemsPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const [adding, setAdding] = createSignal(false);
  const { query, setQuery } = useUrlQueryState<ItemsListState>({
    ...DEFAULT_STATE,
    first: initialPageSize(),
  });

  // Keyed on the serialised variables: equal content never refetches.
  const [data] = createResource(
    () => JSON.stringify(listVariables(params.storeId, query())),
    async serialised => {
      const result = await graphqlFetch(
        CentralItems,
        JSON.parse(serialised) as ReturnType<typeof listVariables>
      );
      return result.kind === 'success'
        ? result.data.centralServer.item.items
        : undefined;
    }
  );
  // Non-suspending: paging and filtering must not remount the table.
  const page = () => gated(data);

  const itemHref = (row: ItemListRow) =>
    `/${params.storeId}/configure/items/${row.id}`;

  const openAdd = () => setAdding(true);
  createAddAction({ name: 'button.add-item', run: openAdd });

  // A memo: DataTable memoises on the array's identity.
  const columns = createMemo((): Column<ItemListRow, ItemsSortKey>[] => [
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
      ...getCellDefinition('name', { headerPosition: 'primary' }),
    },
    {
      c: { accessor: row => row.unit?.name ?? '', id: 'unit' },
      header: () => t('label.unit'),
      ...getCellDefinition('unit'),
    },
    {
      c: { accessor: row => t(ITEM_TYPE_LABEL[row.type]), id: 'type' },
      header: () => t('label.type'),
      ...getTextCell(),
    },
    {
      c: { accessor: row => row.isActive, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <ActiveStatusBadge isActive={ctx.row.original.isActive} />,
    },
  ]);

  const sort = (): SortState<ItemsSortKey> => query().sort;

  return (
    <ConfigurePageFrame
      title={t('items')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-item-button"
          onClick={openAdd}
        >
          {t('button.add-item')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={page()?.nodes ?? []}
        rowKey={row => row.id}
        filters={
          <FilterBar
            filters={FILTERS}
            filter={query().filter}
            onChange={filter => setQuery({ ...query(), filter, offset: 0 })}
          />
        }
        loading={data.loading}
        sort={sort()}
        onSort={(key, desc) =>
          setQuery({ ...query(), sort: { key, desc }, offset: 0 })
        }
        onRowClick={row => navigate(itemHref(row))}
        rowHref={itemHref}
        emptyMessage={t('error.no-items-to-display')}
        pagination={{
          offset: query().offset,
          pageSize: query().first,
          total: page()?.totalCount ?? 0,
          onOffsetChange: offset => setQuery({ ...query(), offset }),
          onPageSizeChange: first => {
            rememberPageSize(first);
            setQuery({ ...query(), first, offset: 0 });
          },
        }}
      />
      <Show when={adding()}>
        <AddItemDialog
          storeId={params.storeId}
          onClose={() => setAdding(false)}
          onSaved={id => {
            setAdding(false);
            navigate(`/${params.storeId}/configure/items/${id}`);
          }}
        />
      </Show>
    </ConfigurePageFrame>
  );
};

export default ItemsPage;
