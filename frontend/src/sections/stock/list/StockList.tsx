import { createMemo, createResource, createSignal } from 'solid-js';
import type { Component, JSX } from 'solid-js';
import type { AggregationFn } from '@tanstack/solid-table';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '../../../api/graphql';
import { gated } from '../../../api/gated';
import { t, tPlural } from '../../../intl';
import { doseEquivalent } from '../stockCalc';
import { Num } from '../../../ui/elements/typography/Num';
import { Page } from '../../../ui/layout/Page/Page';
import { Header } from '../../../ui/layout/Header/Header';
import { Breadcrumb } from '../../../ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '../../../ui/layout/Header/HeaderButtons';
import { Button } from '../../../ui/elements/buttons/Button';
import { createAddAction } from '../../../ui/utils/keyActions';
import { ALT_N } from '../../../ui/utils/shortcuts';
import {
  DataTable,
  type CardGroup,
  type Column,
  type SortState,
} from '../../../ui/elements/table/DataTable';
import {
  getCellDefinition,
  getFlagCell,
  sharedValue,
} from '../../../ui/elements/table/tableHelpers';
import { isRowGrouped } from '../../../ui/elements/table/rowGroups';
import { useIsCompact } from '../../../ui/utils/createMediaQuery';
import { remToPx } from '../../../ui/utils/rem';
import { flashOnArrival } from '../../../ui/utils/createArrivalFlash';
import { createTableConfig } from '../../../api/createTableConfig';
import { FilterBar } from '../../../ui/elements/selectors/FilterBar';
import { PauseIcon, PlusCircleIcon } from '../../../ui/icons';
import { useUrlQueryState } from '../../../list/urlQueryState';
import {
  DEFAULT_PAGE_SIZE,
  initialPageSize,
  rememberPageSize,
} from '../../../list/pageSize';
import { stripEmpty } from '../../../typeHelpers';
import { hasPermission, stockPreferences } from '../../../store/storeContext';
import {
  StockLineGroups,
  StockLines,
  type StockLineGroupsResult,
  type StockLineGroupsVariables,
  type StockLineRowFragment,
  type StockLinesVariables,
} from './stock.generated';
import {
  flatSort,
  groupedSort,
  type LineSort,
  type ListSort,
  type ListSortKey,
} from './groupedSort';
import { filterFields, type StockFilter } from './listFilters';
import { NewStockModal } from './NewStockModal';
import { ExportStockAction } from './actions/ExportStockAction';

// The stock list view (spec/stock S1). The store's stock lines that have packs
// on hand (total > 0 — the always-on hasPacksInStore gate), server-paginated /
// filtered / sorted. Data + URL-backed filter/sort/pagination state are owned
// here; the UI composes library components (Page / Header / FilterBar /
// DataTable). No selection, no bulk footer (spec deviation: stock lines are
// never deleted from this screen).
//
// ONE Column<Row, SortKey, GroupKey> list renders as BOTH the table and the
// card view (spec/stock S1 › card view): each column declares its card slot
// (meta.headerPosition for the header, cardGroup 'more' for the disclosure,
// neither for the always-shown body). Table column order follows the current
// open-mSupply Stock ListView (see columns() below). Sorting is server-driven —
// a column is sortable only when it declares a sortKey AND resolves an accessor
// (TanStack gates header sort on the accessorFn; a pure display column never
// sorts — this is why the old id-only columns were dead, kdd/table-state).
//
// Grouped by item (spec/stock S1 › grouped view), the same table shows the
// server's groups instead: one query pages and sorts by item (stockLineGroups)
// and brings each item's matching lines, which DataTable's rowGroup gathers
// under their item. The page reads isRowGrouped — DataTable's own test — to
// know which list to ask for, so a phone (cards, never grouped) always gets
// the flat list.

type Row = StockLineRowFragment;
type Group = StockLineGroupsResult['stockLineGroups']['nodes'][number];

// Card body groups (spec/stock S1 › card view): one collapsed "More details"
// disclosure holds every column that is neither in the header nor always shown.
type GroupKey = 'more';
const CARD_GROUPS: CardGroup<Row, GroupKey>[] = [
  { key: 'more', disclosure: 'closed' }, // no labelKey → "More details"
];

// The server sort-field unions — a column can only ever name a real key
// (kdd/type-safety): a line's, or a group total's (groupedSort).
type SortKey = ListSortKey;

type StockListState = {
  filter: StockFilter;
  sort: ListSort[];
  // Lines, or groups when grouped: switching resets it to the first page.
  offset: number;
  first: number;
};

const DEFAULT_SORT: LineSort[] = [{ key: 'itemName', desc: false }];

const DEFAULT_STATE: StockListState = {
  // The search (batch or item code/name) is the list's default filter
  // (ui-standards § tables → filtering): seeded present-as-null so its chip is
  // on the bar from the start; stripEmpty keeps it out of the query until
  // typed. Expired stock is hidden on open (#1820) — a removable chip, not a
  // gate. A link that carries its own filter (the dashboard's expiry stats)
  // replaces this whole default, so it lands on exactly the lines it counts.
  filter: { search: null, isExpired: false },
  sort: DEFAULT_SORT,
  offset: 0,
  first: DEFAULT_PAGE_SIZE,
};

// Units = packs × pack size; value = packs × cost price (spec/stock rules —
// always computed, never stored).
const lineUnits = (l: Row) => l.totalNumberOfPacks * l.packSize;
const lineAvailUnits = (l: Row) => l.availableNumberOfPacks * l.packSize;
const lineValue = (l: Row) => l.totalNumberOfPacks * l.costPricePerPack;

const StockList: Component = () => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<StockListState>({
    ...DEFAULT_STATE,
    first: initialPageSize(),
  });
  const [createOpen, setCreateOpen] = createSignal(false);
  const prefs = () => stockPreferences();
  // New stock is an inventory adjustment (spec/stock rules › Permissions,
  // OMS-REG-SMV-02.42): without the permission the button and the empty
  // state's add are disabled with the reason beside them, and Alt+N is listed
  // as unavailable — matching the detail view's Adjust.
  const adjustReason = () =>
    hasPermission('INVENTORY_ADJUSTMENT_MUTATE')
      ? undefined
      : t('messages.adjust-stock-not-allowed');

  // Alt+N — this screen's add action (spec/keyboard KB-R2,
  // OMS-REG-KBD-01.14/.15). Declared by the SCREEN, once, for the two controls
  // that trigger it (the header button and the ghost button in the table's
  // empty slot); each carries `shortcut={ALT_N}` for its badge, neither owns
  // the action.
  createAddAction({
    name: 'button.new-stock',
    run: () => setCreateOpen(true),
    disabledReason: adjustReason,
  });

  // Every column is shown by default; the user hides / reorders / pins them
  // from the Columns control (spec/stock S1). No default columnVisibility
  // overrides — the card view renders only VISIBLE columns, so a lean default
  // table would strip the card of its fields.
  const tableConfig = createTableConfig({ tableId: 'stock-list' });

  // Grouped by item: the table's own test (isRowGrouped), so this page asks
  // for groups exactly when the table will show them.
  const isCompact = useIsCompact();
  const grouped = () => isRowGrouped(tableConfig.config(), isCompact());

  // A user's change to the table's layout that turns grouping on or off (the
  // group toggle, the card toggle, Reset table) goes back to the first page:
  // an offset counts lines in one list and items in the other. Done at the
  // write, not in an effect on grouped(): the global default arriving late, or
  // a resize across the compact breakpoint, isn't the user's change and keeps
  // their page.
  const setConfig: typeof tableConfig.setConfig = (key, value) => {
    const wasGrouped = grouped();
    tableConfig.setConfig(key, value);
    if (grouped() !== wasGrouped) setQuery({ ...query(), offset: 0 });
  };

  const filter = () => ({
    ...stripEmpty(query().filter),
    hasPacksInStore: true,
  });
  const page = () => ({ first: query().first, offset: query().offset });

  const lineVariables = (): StockLinesVariables => ({
    storeId: params.storeId,
    filter: filter(),
    sort: flatSort(query().sort[0], DEFAULT_SORT),
    page: page(),
  });
  const groupVariables = (): StockLineGroupsVariables => ({
    storeId: params.storeId,
    filter: filter(),
    ...groupedSort(query().sort[0]),
    page: page(),
  });

  // Global resource-style fetch (kdd/state-management): the serialised
  // variables are the resource source (a stable string —
  // kdd/solid-reactivity-pitfalls). Only the list on screen fetches: the other
  // resource's source is false. Each is read through `gated`, not `.latest`
  // alone, since the one the user switches to first fetches on that click and
  // a bare `.latest` would suspend the open screen on its first load.
  const [lineData] = createResource(
    () => !grouped() && JSON.stringify(lineVariables()),
    async serialised => {
      const result = await graphqlFetch(
        StockLines,
        JSON.parse(serialised) as StockLinesVariables
      );
      if (result.kind !== 'success') return undefined;
      return result.data.stockLines;
    }
  );
  const [groupData] = createResource(
    () => grouped() && JSON.stringify(groupVariables()),
    async serialised => {
      const result = await graphqlFetch(
        StockLineGroups,
        JSON.parse(serialised) as StockLineGroupsVariables
      );
      if (result.kind !== 'success') return undefined;
      return result.data.stockLineGroups;
    }
  );
  const groups = (): Group[] => gated(groupData)?.nodes ?? [];
  const groupRows = createMemo(() => groups().flatMap(g => g.lines.nodes));
  const groupByItem = createMemo(
    () => new Map(groups().map(group => [group.itemId, group]))
  );

  const rows = (): Row[] =>
    grouped() ? groupRows() : (gated(lineData)?.nodes ?? []);
  const totalCount = () =>
    (grouped() ? gated(groupData) : gated(lineData))?.totalCount ?? 0;
  const loading = () => (grouped() ? groupData.loading : lineData.loading);

  // A group row's figure in a totalled column: the server's total for the
  // item, over its lines that match the filter — the same lines the group
  // opens to, so it agrees with adding them up.
  const groupTotal =
    (total: (group: Group) => number): AggregationFn<Row> =>
    (_columnId, leafRows) => {
      const group = groupByItem().get(leafRows[0]?.original.itemId ?? '');
      return group ? total(group) : undefined;
    };

  // The sort the headers show is the one the list on screen uses: ungrouped, a
  // group-total sort left in the URL reads as the flat list's fallback rather
  // than being rewritten, so it comes back if the user groups again.
  const currentSort = (): SortState<SortKey> | undefined => {
    const s = grouped()
      ? query().sort[0]
      : flatSort(query().sort[0], DEFAULT_SORT)[0];
    return s ? { key: s.key, desc: s.desc ?? false } : undefined;
  };

  // Clicking a sortable header: the DataTable (TanStack) computes the next
  // direction and hands back key + desc; we record it as the list's sort,
  // resetting to the first page. groupedSort / flatSort turn it into each
  // query's own.
  const onSort = (key: SortKey, desc: boolean) =>
    setQuery({ ...query(), sort: [{ key, desc }], offset: 0 });

  const onFilterChange = (filter: StockFilter) =>
    setQuery({ ...query(), filter, offset: 0 });

  const lineHref = (id: string) => `/${params.storeId}/inventory/stock/${id}`;
  const openLine = (id: string) => navigate(lineHref(id));

  // A units figure with the dose equivalent appended as a suffix for vaccine
  // rows when manageVaccinesInDoses is on (spec/stock OMS-REG-INV-02.54) —
  // mirrors the items list's dose display (no bespoke styling).
  const unitsCell = (
    units: number,
    isVaccine: boolean,
    doses: number
  ): JSX.Element => {
    const asDoses = doseEquivalent(units, {
      showDoses: prefs().manageVaccinesInDoses,
      isVaccine,
      doses,
    });
    return asDoses === undefined ? (
      <Num value={units} />
    ) : (
      <>
        <Num value={units} /> (<Num value={asDoses} /> {t('label.doses-short')})
      </>
    );
  };

  // Column order follows the current open-mSupply Stock ListView (Code · Name ·
  // Master lists · Batch · Expiry · Manufacture date · VVM · Location code ·
  // Location name · Unit · Pack size · Pack qty · SOH · Available stock · Cost
  // · Sell · Total · Manufacturer · Activity · Supplier), plus On hold after
  // Batch, which that view lacks. Each column also declares its card slot per
  // spec/stock S1 › card view.
  //
  // The card HEADER is Name-then-Code (the split for this screen), but the
  // TABLE keeps OMS's Code-first order — the one place the two views want a
  // different order (issue #551). So Code is TWO faces: a real table column
  // (Code first, sortable, hidden on the card) and a card-only primary placed
  // AFTER Name. Every other column is a single def serving both views.
  const columns = (): Column<Row, SortKey, GroupKey>[] => [
    {
      // The item — what Group by item groups on (rowGroup), shown nowhere.
      // Keyed on the item id, as the server's groups are: item codes aren't
      // enforced unique, and grouping by code would merge two items. Its
      // cell is the code, which is what the group row's label shows.
      c: { accessor: r => r.itemId, id: 'item' },
      header: () => t('label.code'),
      ...getCellDefinition('itemCode', {
        hideOnTable: true,
        hideOnCard: true,
        hideFromColumnSettings: true,
      }),
      cell: info => info.row.original.item.code,
    },
    {
      // Code — table face (OMS position 1): sortable, hidden on the card.
      c: { accessor: r => r.item.code, id: 'itemCode' },
      sortKey: 'itemCode',
      header: () => t('label.code'),
      ...getCellDefinition('itemCode', { hideOnCard: true }),
    },
    {
      // Name — primary in both views (card title).
      c: { key: 'itemName' },
      sortKey: 'itemName',
      header: () => t('label.name'),
      ...getCellDefinition('itemName', {
        headerPosition: 'primary',
        wrapLines: 2,
      }),
      // A group row names its item beside the code it groups by.
      aggregationFn: sharedValue,
    },
    {
      // Code — card face: the second primary, after Name; absent from the table
      // and from the Columns popover (structural).
      c: { accessor: r => r.item.code, id: 'itemCodeCard' },
      header: () => t('label.code'),
      ...getCellDefinition('itemCode', {
        headerPosition: 'primary',
        hideOnTable: true,
        hideFromColumnSettings: true,
      }),
    },
    {
      // Master lists — card: always shown.
      c: {
        accessor: r => (r.item.masterLists ?? []).map(m => m.name),
        id: 'masterLists',
      },
      header: () => t('label.master-lists'),
      ...getCellDefinition('masterLists'),
    },
    {
      // Batch — card: badge.
      c: { key: 'batch' },
      sortKey: 'batch',
      header: () => t('label.batch'),
      ...getCellDefinition('batch', { headerPosition: 'badge' }),
    },
    {
      // On hold — card: badge, a warning chip beside Batch, so held lines
      // show without opening each one (#1787).
      c: { key: 'onHold' },
      sortKey: 'onHold',
      header: () => t('label.on-hold'),
      ...getFlagCell(
        t('label.on-hold'),
        { headerPosition: 'badge' },
        'warning',
        () => <PauseIcon />
      ),
      // A marker cell is narrow; the header word is the binding constraint.
      size: remToPx(5.5),
    },
    {
      // Expiry — card: always shown.
      c: { key: 'expiryDate' },
      sortKey: 'expiryDate',
      header: () => t('label.expiry-date'),
      ...getCellDefinition('expiryDate'),
    },
    {
      // Manufacture date — card: More details.
      c: { key: 'manufactureDate' },
      sortKey: 'manufactureDate',
      header: () => t('label.manufacture-date'),
      cardGroup: 'more',
      ...getCellDefinition('manufactureDate'),
    },
    ...(prefs().manageVvmStatusForStock
      ? [
          {
            // VVM status — card: More details (gated on the store preference).
            c: {
              accessor: (r: Row) =>
                r.item.isVaccine ? (r.vvmStatus?.description ?? '') : '',
              id: 'vvmStatus',
            },
            header: () => t('label.vvm-status'),
            cardGroup: 'more',
            // No status-chip preset exists yet (docs/CELL_TYPES.md § Status);
            // until one does this is short text, so it at least carries a
            // width rather than falling back to TanStack's default.
            ...getCellDefinition<Row>('vvmStatus'),
          } satisfies Column<Row, SortKey, GroupKey>,
        ]
      : []),
    {
      // Location code — card: More details.
      c: { accessor: r => r.location?.code ?? '', id: 'locationCode' },
      sortKey: 'locationCode',
      header: () => t('label.location-code'),
      cardGroup: 'more',
      // 'locationCode', not 'location': this column's header is the longer
      // "Location code", which needs its own width.
      ...getCellDefinition('locationCode'),
    },
    {
      // Location name — card: More details.
      c: {
        accessor: r => r.location?.name ?? r.locationName ?? '',
        id: 'locationName',
      },
      header: () => t('label.location-name'),
      cardGroup: 'more',
      ...getCellDefinition('locationName'),
    },
    {
      // Unit — card: always shown.
      c: { accessor: r => r.item.unitName ?? '', id: 'unit' },
      header: () => t('label.unit'),
      ...getCellDefinition('unit'),
      aggregationFn: sharedValue,
    },
    {
      // Pack size — card: always shown.
      c: { key: 'packSize' },
      sortKey: 'packSize',
      header: () => t('label.pack-size'),
      ...getCellDefinition('packSize'),
    },
    {
      // Pack qty — card: More details.
      c: { accessor: r => r.totalNumberOfPacks, id: 'numberOfPacks' },
      sortKey: 'numberOfPacks',
      header: () => t('label.pack-qty'),
      cardGroup: 'more',
      ...getCellDefinition('numberOfPacks'),
      // No group total: an item's batches can differ in pack size, so their
      // packs don't add up to one figure (REVIEW.md › Units). SOH is the
      // item's quantity.
      aggregationFn: undefined,
    },
    {
      // SOH — card: More details. Worked out per line in the browser, so only
      // the grouped list (a server total per item) sorts by it. The cell reads
      // getValue, not the row's line, so a group row shows its total; the
      // vaccine figures are the item's, the same on every line of a group.
      c: { accessor: r => lineUnits(r), id: 'soh' },
      ...(grouped() ? { sortKey: 'stockOnHand' as const } : {}),
      header: () => t('label.soh'),
      cardGroup: 'more',
      ...getCellDefinition('units'),
      aggregationFn: groupTotal(g => g.stockOnHand),
      cell: info =>
        unitsCell(
          info.getValue<number>(),
          info.row.original.item.isVaccine,
          info.row.original.item.doses
        ),
    },
    {
      // Available stock — card: always shown. Sorts and totals as SOH.
      c: { accessor: r => lineAvailUnits(r), id: 'availableStock' },
      ...(grouped() ? { sortKey: 'availableStockOnHand' as const } : {}),
      header: () => t('label.available-stock'),
      ...getCellDefinition('units'),
      aggregationFn: groupTotal(g => g.availableStockOnHand),
      cell: info =>
        unitsCell(
          info.getValue<number>(),
          info.row.original.item.isVaccine,
          info.row.original.item.doses
        ),
    },
    {
      // Cost price — card: More details.
      c: { key: 'costPricePerPack' },
      sortKey: 'costPricePerPack',
      header: () => t('label.pack-cost-price'),
      cardGroup: 'more',
      ...getCellDefinition('costPricePerPack'),
      // A per-pack price has no item total: the currency preset's sum would
      // add up the batches' prices, so a group row leaves it blank.
      aggregationFn: undefined,
    },
    {
      // Sell price — card: More details.
      c: { key: 'sellPricePerPack' },
      sortKey: 'sellPricePerPack',
      header: () => t('label.pack-sell-price'),
      cardGroup: 'more',
      ...getCellDefinition('sellPricePerPack'),
      aggregationFn: undefined,
    },
    {
      // Total — card: More details. Sorts and totals as SOH.
      c: { accessor: r => lineValue(r), id: 'total' },
      ...(grouped() ? { sortKey: 'totalValue' as const } : {}),
      header: () => t('label.total'),
      cardGroup: 'more',
      ...getCellDefinition('total'),
      aggregationFn: groupTotal(g => g.totalValue),
    },
    {
      // Manufacturer — card: More details.
      c: { accessor: r => r.manufacturer?.name ?? '', id: 'manufacturer' },
      header: () => t('label.manufacturer'),
      cardGroup: 'more',
      ...getCellDefinition('manufacturer'),
    },
    {
      // Activity (the line's campaign) — card: More details. Sorts by the
      // campaign's name server-side.
      c: { accessor: r => r.campaign?.name ?? '', id: 'campaign' },
      sortKey: 'campaign',
      header: () => t('label.activity'),
      cardGroup: 'more',
      ...getCellDefinition('activity'),
    },
    {
      // Supplier — card: More details. Blank renders "Inventory adjustment".
      c: { accessor: r => r.supplierName ?? '', id: 'supplierName' },
      sortKey: 'supplierName',
      header: () => t('label.supplier'),
      cardGroup: 'more',
      ...getCellDefinition('supplierName'),
      cell: info => {
        const supplier = info.getValue<string>();
        return supplier && supplier.length > 0
          ? supplier
          : t('label.inventory-adjustment');
      },
    },
  ];

  const crumbs = () => [{ label: t('stock') }];

  const emptyCreate = (): JSX.Element => (
    <Button
      variant="ghost"
      shortcut={ALT_N}
      data-testid="nothing-here-create-button"
      disabled={!!adjustReason()}
      disabledReason={adjustReason()}
      onClick={() => setCreateOpen(true)}
    >
      {t('button.add-new-stock')}
    </Button>
  );

  return (
    <Page
      fillBody
      header={
        <Header>
          <Breadcrumb crumbs={crumbs()} />
          <HeaderButtons>
            <Button
              icon={<PlusCircleIcon />}
              shortcut={ALT_N}
              data-testid="new-stock-button"
              disabled={!!adjustReason()}
              disabledReason={adjustReason()}
              onClick={() => setCreateOpen(true)}
            >
              {t('button.new-stock')}
            </Button>
            <ExportStockAction
              storeId={params.storeId}
              filter={() => query().filter}
              sort={() => flatSort(query().sort[0], DEFAULT_SORT)}
              grouped={grouped}
            />
          </HeaderButtons>
        </Header>
      }
    >
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={row => row.id}
        // Filters live in the table's own toolbar (ui-standards § tables →
        // filtering), never the page header; state stays URL-backed here.
        filters={
          <FilterBar
            filters={filterFields()}
            filter={query().filter}
            onChange={onFilterChange}
          />
        }
        loading={loading()}
        rowGroup={{
          columnId: 'item',
          label: () => t('label.group-by-item'),
        }}
        sort={currentSort()}
        onSort={onSort}
        onRowClick={row => openLine(row.id)}
        rowHref={row => lineHref(row.id)}
        showCardToggle
        cardGroups={CARD_GROUPS}
        emptyMessage={t('error.no-stock')}
        empty={emptyCreate()}
        config={tableConfig.config()}
        setConfig={setConfig}
        onSaveGlobalDefault={
          tableConfig.offerGlobalDefault()
            ? tableConfig.saveGlobalTableConfig
            : undefined
        }
        saveGlobalDefaultReason={tableConfig.globalDefaultReason()}
        pagination={{
          offset: query().offset,
          pageSize: query().first,
          total: totalCount(),
          totalLabel: grouped()
            ? count => tPlural('pagination.items-total', count)
            : undefined,
          onOffsetChange: offset => setQuery({ ...query(), offset }),
          onPageSizeChange: first => {
            rememberPageSize(first);
            setQuery({ ...query(), first, offset: 0 });
          },
        }}
      />
      <NewStockModal
        open={createOpen()}
        storeId={params.storeId}
        onClose={() => setCreateOpen(false)}
        onCreated={id => {
          setCreateOpen(false);
          // The new line's screen confirms the create (OMS-REG-SMV-02.48).
          flashOnArrival(id, t('messages.stock-line-added'));
          openLine(id);
        }}
      />
    </Page>
  );
};

export default StockList;
