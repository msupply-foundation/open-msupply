import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '@/ui/layout/Header/HeaderButtons';
import { Button } from '@/ui/elements/buttons/Button';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import {
  DataTable,
  type Column,
  type SortState,
} from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getDateCell,
  getNumberCell,
  getTextCell,
} from '@/ui/elements/table/tableHelpers';
import { remToPx } from '@/ui/utils/rem';
import { createTableConfig } from '@/api/createTableConfig';
import { StatusChip } from '@/ui/elements/feedback/StatusChip';
import { FilterBar } from '@/ui/elements/selectors/FilterBar';
import { PlusCircleIcon } from '@/ui/icons';
import { useUrlQueryState } from '@/list/urlQueryState';
import {
  DEFAULT_PAGE_SIZE,
  initialPageSize,
  rememberPageSize,
} from '@/list/pageSize';
import { clampPageOffset, settledTotal } from '@/list/clampPageOffset';
import { hasPermission } from '@/store/storeContext';
import { userGuideUrl } from '../../help/helpLogic';
import { locale } from '@/intl';
import {
  browserTimezoneOffsetHours,
  isTenderDeletable,
  tenderListVariables,
  type TenderFilter,
  type TenderListState,
  type TenderSortKey,
  type TenderSelection,
} from '../tenderOverview';
import {
  tenderStatusColour,
  tenderStatusLabel,
} from '../../procurement/frame/tenderStatus';
import {
  methodText,
  sourcingTypeText,
  termText,
} from '../../procurement/frame/tenderDetails';
import { Tenders, type TenderRowFragment } from './tenders.generated';
import { filterFields } from './listFilters';
import { CreateTenderModal } from '../create/CreateTenderModal';
import { ExportTendersAction } from './ExportTendersAction';
import { TenderBulkActions } from './TenderBulkActions';

type Row = TenderRowFragment;

// Default order: tender number, newest first (rules § listing tenders),
// declared once. The list has no default filter.
const DEFAULT_STATE: TenderListState = {
  filter: {},
  sort: [{ key: 'number', desc: true }],
  offset: 0,
  first: DEFAULT_PAGE_SIZE,
};

// The tenders list (spec/procurement/overview S1): the standard list screen,
// store-scoped, composed as the purchase-orders list is. The destination is
// gated by the navigation registry, so the screen carries no view gate of its
// own; creating, duplicating and deleting need the "create and edit tenders"
// ability.
const TendersList: Component = () => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<TenderListState>({
    ...DEFAULT_STATE,
    first: initialPageSize(),
  });
  const [createOpen, setCreateOpen] = createSignal(false);
  const canCreate = () => hasPermission('TENDER_MUTATE');

  createAddAction({
    name: 'tender.overview.new-tender',
    run: () => setCreateOpen(true),
    disabled: () => !canCreate(),
  });

  // Method, Sourcing, Our reference, Advertisement date and Term drop out on a
  // narrow viewport.
  const tableConfig = createTableConfig({
    tableId: 'tenders',
    defaultConfig: {
      compact: {
        viewMode: 'card',
        columnVisibility: {
          method: false,
          sourcing: false,
          reference: false,
          advertisedDatetime: false,
          term: false,
        },
      },
    },
  });

  const variables = createMemo(() =>
    tenderListVariables(params.storeId, query(), browserTimezoneOffsetHours())
  );

  // The resource source is the serialised variables, so equal states don't
  // refetch (kdd/solid-reactivity-pitfalls).
  const [data, { refetch }] = createResource(
    () => JSON.stringify(variables()),
    async serialised => {
      const result = await graphqlFetch(
        Tenders,
        JSON.parse(serialised) as ReturnType<typeof variables>
      );
      if (result.kind !== 'success') return undefined;
      return result.data.tenders;
    }
  );

  const rows = (): Row[] => data.latest?.nodes ?? [];
  const totalCount = () => data.latest?.totalCount ?? 0;

  // Each selected tender carries what the bulk actions need, read off its row
  // as it is selected so a tender chosen on an earlier page keeps it.
  const [selection, setSelection] = createSignal<TenderSelection[]>([]);
  const selectedIds = createMemo(() => selection().map(s => s.id));
  const onSelectionChange = (ids: string[]) => {
    const known = new Map(selection().map(s => [s.id, s]));
    setSelection(
      ids.map(id => {
        const kept = known.get(id);
        if (kept) return kept;
        const row = rows().find(r => r.id === id);
        return {
          id,
          number: row?.number,
          deletable: row ? isTenderDeletable(row) : false,
        };
      })
    );
  };
  const clearSelection = () => setSelection([]);

  clampPageOffset({
    total: () => settledTotal(data, page => page.totalCount),
    offset: () => query().offset,
    pageSize: () => query().first,
    setOffset: offset => setQuery({ ...query(), offset }),
  });

  const currentSort = (): SortState<TenderSortKey> | undefined => {
    const s = query().sort?.[0];
    return s ? { key: s.key, desc: s.desc ?? false } : undefined;
  };
  const onSort = (key: TenderSortKey, desc: boolean) =>
    setQuery({ ...query(), sort: [{ key, desc }], offset: 0 });
  const onFilterChange = (filter: TenderFilter) => {
    setQuery({ ...query(), filter, offset: 0 });
    clearSelection();
  };

  // Every status opens, on the tender's current step (no tab).
  const openRow = (row: Row) =>
    navigate(`/${params.storeId}/replenishment/procurement/${row.id}`);

  const columns = (): Column<Row, TenderSortKey>[] => [
    {
      c: { key: 'number' },
      sortKey: 'number',
      header: () => t('label.number'),
      ...getNumberCell(),
      size: remToPx(6),
    },
    {
      c: { key: 'status' },
      sortKey: 'status',
      header: () => t('label.status'),
      cell: info => {
        const status = info.getValue<Row['status']>();
        return (
          <StatusChip
            label={tenderStatusLabel(status)}
            colour={tenderStatusColour(status)}
          />
        );
      },
      meta: { headerPosition: 'badge' },
      size: remToPx(13),
      maxSize: remToPx(15),
    },
    {
      c: { accessor: row => row.description ?? '', id: 'description' },
      sortKey: 'description',
      header: () => t('label.description'),
      ...getTextCell({ headerPosition: 'primary', wrapLines: 2 }),
      size: remToPx(24),
    },
    {
      c: { accessor: row => methodText(row), id: 'method' },
      header: () => t('label.method'),
      ...getTextCell(),
      size: remToPx(10),
    },
    {
      c: {
        accessor: row => sourcingTypeText(row),
        id: 'sourcing',
      },
      header: () => t('tender.overview.column-sourcing'),
      ...getTextCell(),
      size: remToPx(8),
    },
    {
      c: { accessor: row => row.reference ?? '', id: 'reference' },
      header: () => t('label.our-reference'),
      ...getTextCell(),
      size: remToPx(10),
    },
    {
      c: { key: 'createdDatetime' },
      sortKey: 'createdDatetime',
      header: () => t('label.created'),
      ...getCellDefinition('createdDatetime'),
    },
    {
      c: { key: 'advertisedDatetime' },
      header: () => t('label.advertisement-date'),
      ...getDateCell(),
      size: remToPx(10),
    },
    {
      c: { key: 'responseDeadlineDatetime' },
      sortKey: 'responseDeadlineDatetime',
      header: () => t('label.response-deadline'),
      ...getDateCell(),
      size: remToPx(10),
    },
    {
      c: { accessor: row => termText(row), id: 'term' },
      header: () => t('label.term'),
      ...getTextCell(),
      size: remToPx(11),
    },
  ];

  const crumbs = () => [{ label: t('label.tenders') }];

  // The empty state speaks of a store with no tenders at all; a list filtered
  // to nothing says so plainly.
  const storeHasNone = () =>
    !data.loading && totalCount() === 0 && !hasLiveFilter();
  const hasLiveFilter = () =>
    Object.values(query().filter).some(value => value != null);

  return (
    <Page
      fillBody
      header={
        <Header>
          <Breadcrumb crumbs={crumbs()} />
          <HeaderButtons>
            <Show when={canCreate()}>
              <Button
                icon={<PlusCircleIcon />}
                shortcut={ALT_N}
                data-testid="new-tender-button"
                onClick={() => setCreateOpen(true)}
              >
                {t('tender.overview.new-tender')}
              </Button>
            </Show>
            <ExportTendersAction
              storeId={params.storeId}
              state={() => query()}
            />
          </HeaderButtons>
        </Header>
      }
    >
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={r => r.id}
        filters={
          <FilterBar
            filters={filterFields()}
            filter={query().filter}
            onChange={onFilterChange}
          />
        }
        loading={data.loading}
        sort={currentSort()}
        onSort={onSort}
        onRowClick={openRow}
        emptyTitle={
          storeHasNone() ? t('tender.overview.empty-title') : undefined
        }
        emptyMessage={
          storeHasNone() ? t('tender.overview.empty-message') : undefined
        }
        empty={
          <Show when={storeHasNone()}>
            <a
              href={userGuideUrl(locale())}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="tenders-user-guide-link"
            >
              {t('tender.overview.empty-guide-link')}
            </a>
            <Show when={canCreate()}>
              <Button
                variant="ghost"
                shortcut={ALT_N}
                data-testid="nothing-here-create-button"
                onClick={() => setCreateOpen(true)}
              >
                {t('tender.overview.new-tender')}
              </Button>
            </Show>
          </Show>
        }
        enableSelection={canCreate()}
        selectedIds={selectedIds()}
        onSelectionChange={onSelectionChange}
        selectionActions={
          <Show when={canCreate()}>
            <TenderBulkActions
              storeId={params.storeId}
              selection={selection}
              refetchList={() => void refetch()}
              clearSelection={clearSelection}
            />
          </Show>
        }
        config={tableConfig.config()}
        setConfig={tableConfig.setConfig}
        configIsDefault={tableConfig.isConfigDefault()}
        onSaveGlobalDefault={
          tableConfig.canSaveGlobalDefault()
            ? tableConfig.saveGlobalTableConfig
            : undefined
        }
        pagination={{
          offset: query().offset,
          pageSize: query().first,
          total: totalCount(),
          onOffsetChange: offset => setQuery({ ...query(), offset }),
          onPageSizeChange: first => {
            rememberPageSize(first);
            setQuery({ ...query(), first, offset: 0 });
          },
        }}
      />
      <CreateTenderModal
        open={createOpen()}
        onClose={() => setCreateOpen(false)}
      />
    </Page>
  );
};

export default TendersList;
