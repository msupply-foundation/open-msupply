import { createMemo, createSignal, Show } from 'solid-js';
import { createStore } from 'solid-js/store';
import {
  dateToCalendarDate,
  calendarDateToInstant,
  instantToCalendarDate,
} from '../intl/calendarDate';
import {
  DataTable,
  type CardGroup,
  type Column,
  type SortState,
} from '../ui/elements/table/DataTable';
import {
  CommentHeader,
  formatCurrencyCell,
  getCellDefinition,
  getNumberCell,
} from '../ui/elements/table/tableHelpers';
import { Pagination } from '../ui/elements/table/Pagination';
import type {
  TableConfig,
  TableConfigKey,
  ViewMode,
} from '../ui/elements/table/tableConfig';
import { remToPx } from '../ui/utils/rem';
import { ShellFullScreenContext } from '../ui/layout/AppShell/shellContext';
import { ContentContainer } from '../ui/layout/ContentContainer/ContentContainer';
import { Stack } from '../ui/layout/Stack/Stack';
import { DashboardCard } from '../ui/elements/dashboard/DashboardCard';
import { StatusChip } from '../ui/elements/feedback/StatusChip';
import { TextField } from '../ui/elements/inputs/TextField';
import { NumberField } from '../ui/elements/inputs/NumberField';
import { CurrencyField } from '../ui/elements/inputs/CurrencyField';
import { DateField } from '../ui/elements/inputs/DateField';
import { Select } from '../ui/elements/selectors/Select';
import {
  FilterBar,
  FilterCombobox,
  FilterMultiSelect,
  FilterTextInput,
  type Filter,
} from '../ui/elements/selectors/FilterBar';
import { Button } from '../ui/elements/buttons/Button';
import { IconButton } from '../ui/elements/buttons/IconButton';
import {
  InfoIcon,
  LockIcon,
  MessageSquareIcon,
  StockIcon,
  TrashIcon,
} from '../ui/icons';
import { Text } from '../ui/elements/typography/Text';
import {
  AnatomyTree,
  Intro,
  Lead,
  Note,
  SectionTOC,
  type AnatomyNode,
} from './common';
import type { PageMetadata } from './metadata';
import { createLocalPagination } from '../ui/elements/table/createLocalPagination';
import { RowDragDemo } from './RowDragDemo';

/*
 * The Table & Card anatomy page (Layout Elements) — the interactive companion
 * to docs/CARD_TABLE_MODEL.md. It walks the shared DataTable's ONE model up
 * from the simplest three-prop table to a sophisticated card, one
 * DashboardCard per step. The two ASSEMBLED results — the model composing a
 * real list / detail table — are the Pages demos (#/showcase/table,
 * #/showcase/detail-table), which reuse the real generated row types; this
 * page instead uses a small, clean teaching dataset (below) so each step reads
 * at a glance. The full field reference lives in docs/CARD_TABLE_MODEL.md (+
 * docs/CELL_TYPES.md for the cell presets); keep this page's demos in step
 * with what those docs describe.
 *
 * Dogfooding (kdd/showcase-harness): the demos ARE the real src/ui DataTable —
 * only the page column (ContentContainer + Stack), the demo sections
 * (DashboardCard) and the prose (Intro/Lead/Note/AnatomyTree) are chrome.
 */

// --- The teaching dataset
// A small, self-contained stock list — deliberately NOT a generated GraphQL
// type (unlike the Pages demos): a teaching page wants the fewest, plainest
// fields that still exercise every cell type. Field names match the
// getCellDefinition common keys (code / name / packSize / total / expiryDate /
// comment) so the demo columns read exactly as a real vertical's would;
// `quantity` is the one field that ISN'T a common key, so it uses the explicit
// getNumberCell() helper — the two ways to size a column, side by side.
type StockStatus = 'active' | 'onHold' | 'discontinued';

type StockLine = {
  id: string;
  code: string;
  name: string;
  status: StockStatus;
  quantity: number;
  packSize: number;
  total: number;
  expiryDate: string | null;
  comment: string | null;
};

// Sort keys (the columns a header click can sort by) and card body-group ids.
// One vocabulary shared across every demo so the columns type-check uniformly;
// a given demo only sets the sortKeys / cardGroups it actually uses.
type SortKey =
  'code' | 'name' | 'status' | 'quantity' | 'packSize' | 'total' | 'expiryDate';
type GroupKey = 'details' | 'more';

// status → its label + a --status-* token (colour literals live only in
// tokens.css; the chip tints from the one value). Green / amber / grey read as
// active / on-hold / discontinued.
const STATUS: Record<StockStatus, { label: string; colour: string }> = {
  active: { label: 'Active', colour: 'var(--status-verified)' },
  onHold: { label: 'On hold', colour: 'var(--status-picked)' },
  discontinued: { label: 'Discontinued', colour: 'var(--status-new)' },
};

const StatusCell = (props: { status: StockStatus }) => (
  <StatusChip
    label={STATUS[props.status].label}
    colour={STATUS[props.status].colour}
  />
);

const ITEMS = [
  { code: 'AMOX500', name: 'Amoxicillin 500mg capsules' },
  { code: 'PARA500', name: 'Paracetamol 500mg tablets' },
  { code: 'IBU200', name: 'Ibuprofen 200mg tablets' },
  { code: 'MET850', name: 'Metformin 850mg tablets' },
  { code: 'SALB100', name: 'Salbutamol 100mcg inhaler' },
  { code: 'OME20', name: 'Omeprazole 20mg capsules' },
  { code: 'CEFT1G', name: 'Ceftriaxone 1g injection' },
  { code: 'ORS1', name: 'Oral rehydration salts' },
];
const STATUSES: StockStatus[] = ['active', 'onHold', 'discontinued'];
const COMMENTS: (string | null)[] = [
  'Cold chain',
  null,
  'Short-dated',
  null,
  null,
];
const PACK_SIZES = [1, 10, 20, 30, 50, 100];

// A stored instant for the given local calendar day, via the shared
// conversion — so the mock rows display the intended day in any timezone.
const isoDay = (month: number, day: number, year: number): string =>
  calendarDateToInstant(dateToCalendarDate(new Date(year, month - 1, day)));

// Expiry dates are generated RELATIVE to today so the near-expiry red tone
// (getExpiryDateCell: ≤3 months out, past included) always has live examples
// whenever the showcase is opened. `day` stays 1–28, so every month is safe.
const monthsFromNow = (months: number, day: number): string => {
  const now = new Date();
  const m = now.getMonth() + months;
  const year = now.getFullYear() + Math.floor(m / 12);
  return isoDay((((m % 12) + 12) % 12) + 1, day, year);
};

// A spread of expiry states, arranged so the first three rows (the card demos
// show three) already include one far (black) and one near (red): a blank, a
// near date (≤3mo → red), a just-expired date (→ red), else safely far out.
const expiryMonthsFor = (i: number): number | null =>
  i % 8 === 5 ? null : i % 5 === 1 ? 1 : i % 7 === 3 ? -1 : 8 + (i % 18);

// A deterministic 24-row dataset (no Math.random — stable across reloads).
// The small demos slice the first few rows; the working table paginates all 24.
const DATA: StockLine[] = Array.from({ length: 24 }, (_, i): StockLine => {
  const item = ITEMS[i % ITEMS.length];
  const quantity = ((i * 13) % 90) + 1;
  const packSize = PACK_SIZES[i % PACK_SIZES.length];
  const cost = (i % 9) + 1.5;
  const em = expiryMonthsFor(i);
  const day = (i % 27) + 1;
  return {
    id: `sl-${i + 1}`,
    code: item.code,
    name: item.name,
    status: STATUSES[i % STATUSES.length],
    quantity,
    packSize,
    total: Number((quantity * cost).toFixed(2)),
    expiryDate: em === null ? null : monthsFromNow(em, day),
    comment: COMMENTS[i % COMMENTS.length],
  };
});

// --- Shared column pieces
// The card title + status badge recur across the card demos. Each returns an
// explicit Column literal (not a config the table interprets — kdd/explicit-
// composition), so a demo still spells out the rest of its columns inline.

// The card title: the name as the header's inline-start `primary` cell (header
// cells are unlabelled by default). Structural, so it's kept out of the Columns
// popover. In TABLE view it's just the wide text "sink" column.
const namePrimaryCol = <G extends string = never>(): Column<
  StockLine,
  SortKey,
  G
> => ({
  c: { key: 'name' },
  header: () => 'Name',
  ...getCellDefinition<StockLine>('name', {
    headerPosition: 'primary',
    hideFromColumnSettings: true,
  }),
});

// The status badge: the header's inline-end `badge` cell in card view, a chip
// cell in table view — one column, both faces.
const statusBadgeCol = <G extends string = never>(): Column<
  StockLine,
  SortKey,
  G
> => ({
  c: { key: 'status' },
  header: () => 'Status',
  cell: info => <StatusCell status={info.getValue<StockStatus>()} />,
  meta: { headerPosition: 'badge' },
});

// A minimal stand-in for createTableConfig (which needs store context the
// standalone showcase lacks): a local signal holding the resolved TableConfig,
// and a setConfig that merges one field — enough to drive the card⇄table toggle
// and the Columns popover in a demo. `viewMode` seeds the starting view.
const createViewConfig = (initial: ViewMode) => {
  const [config, setConfig] = createSignal<TableConfig>({ viewMode: initial });
  const set = <K extends TableConfigKey>(key: K, value: TableConfig[K]) =>
    setConfig(current => ({ ...current, [key]: value }));
  return { config, setConfig: set };
};

const CARD_GROUPS_DETAILS: CardGroup<StockLine, GroupKey>[] = [
  // A boxed, captioned body group (kdd caption + icon-as-factory: one node per
  // card, never a shared element).
  {
    key: 'details',
    labelKey: 'label.details',
    icon: () => <StockIcon />,
    panel: true,
  },
];

const CARD_GROUPS_MORE: CardGroup<StockLine, GroupKey>[] = [
  // A collapsed disclosure (secondary content). No labelKey → the header falls
  // back to "More details"; the preview shows the total while it's collapsed.
  {
    key: 'more',
    disclosure: 'closed',
    disclosurePreview: row => <>{formatCurrencyCell(row.total)}</>,
  },
];

// Sort accessor for the working table's client-side sort (stands in for the
// server handing back a pre-ordered page).
const sortValue = (r: StockLine, key: SortKey): string | number => {
  switch (key) {
    case 'code':
      return r.code;
    case 'name':
      return r.name;
    case 'status':
      return r.status;
    case 'quantity':
      return r.quantity;
    case 'packSize':
      return r.packSize;
    case 'total':
      return r.total;
    case 'expiryDate':
      return r.expiryDate ?? '';
  }
};

// ============================================================================
// § Table basics
// ============================================================================

// 1 — The simplest table: three props (columns / rows / rowKey) and columns
// that spell only identity + header. TanStack renders each value as-is over a
// semantic <table>; no toolbar, no footer, no card view.
const BareTable = () => {
  const columns: Column<StockLine, SortKey>[] = [
    { c: { key: 'code' }, header: () => 'Code' },
    { c: { key: 'name' }, header: () => 'Name' },
    { c: { key: 'quantity' }, header: () => 'Quantity' },
  ];
  return (
    <DataTable columns={columns} rows={DATA.slice(0, 5)} rowKey={r => r.id} />
  );
};

// 2 — Cell types & widths: the same rows, now with getCellDefinition presets —
// each key picks a cell's rendering + alignment + default width (Code, the Text
// sink, Number, Currency, the near-expiry-red Expiry, the Comment icon).
// `quantity` isn't a common key, so it takes the explicit getNumberCell() and
// sets its own width — the two sizing routes, side by side.
const CellTypesTable = () => {
  const columns: Column<StockLine, SortKey>[] = [
    {
      c: { key: 'code' },
      header: () => 'Code',
      ...getCellDefinition<StockLine>('code'),
    },
    {
      c: { key: 'name' },
      header: () => 'Name',
      ...getCellDefinition<StockLine>('name'),
    },
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
      size: remToPx(6),
    },
    {
      c: { key: 'packSize' },
      header: () => 'Pack size',
      ...getCellDefinition<StockLine>('packSize'),
    },
    {
      c: { key: 'total' },
      header: () => 'Total',
      ...getCellDefinition<StockLine>('total'),
    },
    {
      c: { key: 'expiryDate' },
      header: () => 'Expiry',
      ...getCellDefinition<StockLine>('expiryDate'),
    },
    {
      c: { key: 'comment' },
      header: () => <CommentHeader />,
      ...getCellDefinition<StockLine>('comment'),
    },
  ];
  return (
    <DataTable columns={columns} rows={DATA.slice(0, 6)} rowKey={r => r.id} />
  );
};

// 3 — The proportion (fullness) cell: a value read against a CAPACITY rather
// than on its own. Storage locations are its real consumer (the locations
// list's Volume used column), so the demo rows are locations: a capacity in m³,
// the volume of stock in them, and the proportion the cell draws. The
// proportion is computed here the plain way — used ÷ capacity × 100 — including
// for the row with NO capacity, whose division by zero reaches the cell as
// Infinity and renders blank (there is nothing to be a proportion of).
type StorageLocation = {
  id: string;
  code: string;
  name: string;
  volume: number;
  volumeUsed: number;
};

const LOCATIONS: StorageLocation[] = [
  {
    id: 'l1',
    code: 'CR-01',
    name: 'Cold room 1',
    volume: 1000,
    volumeUsed: 250,
  },
  {
    id: 'l2',
    code: 'CR-02',
    name: 'Cold room 2',
    volume: 500,
    volumeUsed: 430,
  },
  { id: 'l3', code: 'SH-A3', name: 'Shelf A3', volume: 20, volumeUsed: 26 },
  { id: 'l4', code: 'SH-B1', name: 'Shelf B1', volume: 100, volumeUsed: 0 },
  { id: 'l5', code: 'BULK', name: 'Bulk store', volume: 0, volumeUsed: 40 },
];

const ProportionTable = () => {
  const columns: Column<StorageLocation, never>[] = [
    {
      c: { key: 'code' },
      header: () => 'Code',
      ...getCellDefinition<StorageLocation>('code'),
    },
    {
      c: { key: 'name' },
      header: () => 'Name',
      ...getCellDefinition<StorageLocation>('name'),
    },
    {
      c: { key: 'volume' },
      header: () => 'Volume (m³)',
      ...getNumberCell<StorageLocation>(),
      size: remToPx(7),
    },
    {
      c: { key: 'volumeUsed' },
      header: () => 'Volume used (m³)',
      ...getNumberCell<StorageLocation>(),
      size: remToPx(9),
    },
    {
      // The proportion cell: its VALUE is the proportion as a percentage, so
      // the `volumeUsed` key resolves the bar + its width in one spread.
      c: {
        accessor: row => (row.volumeUsed / row.volume) * 100,
        id: 'fullness',
      },
      header: () => 'Fullness',
      ...getCellDefinition<StorageLocation>('volumeUsed'),
    },
  ];
  return <DataTable columns={columns} rows={LOCATIONS} rowKey={r => r.id} />;
};

// The working table's filter, in the same shape a real list uses: a GraphQL-
// native filter object whose keys the FilterBar adds/removes/edits (a key
// present-as-null is an added-but-empty chip). The page reads it straight into
// its client-side predicate below — no flat value model (kdd/type-safety).
type DemoFilter = {
  search?: string | null;
  status?: StockStatus[] | null;
  item?: string | null;
};

// The status options offered in the multi-select, derived from the one STATUS
// map so the labels stay defined in a single place.
const STATUS_OPTIONS: { value: StockStatus; label: string }[] = STATUSES.map(
  s => ({ value: s, label: STATUS[s].label })
);

// The addable filters (FilterBar's `filters`): a stable module const so the
// chip <For> reuses rows across edits (see FilterBar's note). Each field owns
// one key and composes an explicit control (kdd/explicit-composition) — a
// search box over code/name, and a multi-select over the status enum (match
// ANY of the chosen statuses).
const FILTER_FIELDS: Filter<DemoFilter>[] = [
  {
    key: 'search',
    label: () => 'Search',
    render: props => (
      <FilterTextInput
        label="Search"
        placeholder="Code or name"
        testId={props.testId}
        value={props.filter().search ?? ''}
        // Client-side set, so commit every keystroke (debounceMs 0) rather
        // than waiting for a server round-trip.
        debounceMs={0}
        onInput={value => props.setPartialFilter({ search: value || null })}
      />
    ),
  },
  {
    key: 'status',
    label: () => 'Status',
    render: props => (
      <FilterMultiSelect
        label="Status"
        testId={props.testId}
        placeholder="Any"
        values={props.filter().status ?? []}
        options={STATUS_OPTIONS}
        onChange={values =>
          props.setPartialFilter({ status: values.length ? values : null })
        }
      />
    ),
  },
  {
    key: 'item',
    label: () => 'Item',
    render: props => (
      <FilterCombobox
        label="Item"
        placeholder="Item"
        items={ITEMS}
        itemToString={i => `${i.code} — ${i.name}`}
        itemToValue={i => i.code}
        testId={props.testId}
        focusTarget={props.focusTarget}
        value={props.filter().item ?? undefined}
        onChange={i => props.setPartialFilter({ item: i?.code ?? null })}
      />
    ),
  },
];

// 3 — A working table: the toolbar/footer features a real list ships, all on
// one table — a filter bar (filters), sortable headers (sort/onSort), a
// selection checkbox + action footer (enableSelection/selectionActions), the
// pager (pagination), and the Settings popover (config/setConfig). Each is one
// optional prop; the page owns the state and hands the table a pre-filtered,
// pre-sorted, pre-sliced page of rows.
const WorkingTable = () => {
  const [sort, setSort] = createSignal<SortState<SortKey>>({
    key: 'name',
    desc: false,
  });
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  const [filter, setFilter] = createSignal<DemoFilter>({});
  const { config, setConfig } = createViewConfig('table');
  // Reset is offered only when the user has overridden a column (visibility /
  // order / pinning) — mirrors createTableConfig's isConfigDefault.
  const configIsDefault = () => {
    const c = config();
    return !c.columnVisibility && !c.columnOrder && !c.columnPinning;
  };
  // A filter edit resets to the first page, like a real list — the current
  // offset may be past the end of the narrowed result set.
  const onFilterChange = (next: DemoFilter) => {
    setFilter(next);
    page.reset();
  };

  // Client-side stand-in for the server's WHERE: search matches code OR name;
  // status matches ANY of the chosen values. A null/empty value (an added-but-
  // empty chip) is ignored — mirrors the page stripping empty keys before it
  // queries.
  const filtered = createMemo(() => {
    const { search, status, item } = filter();
    const needle = search?.trim().toLowerCase();
    return DATA.filter(r => {
      if (item && r.code !== item) return false;
      if (status && status.length && !status.includes(r.status)) return false;
      if (
        needle &&
        !r.code.toLowerCase().includes(needle) &&
        !r.name.toLowerCase().includes(needle)
      )
        return false;
      return true;
    });
  });

  const sorted = createMemo(() => {
    const { key, desc } = sort();
    return [...filtered()].sort((a, b) => {
      const av = sortValue(a, key);
      const bv = sortValue(b, key);
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return desc ? -cmp : cmp;
    });
  });
  // Pages the FILTERED set, so the page total tracks the active filter.
  // Changeable page size, with nowhere to keep the choice.
  const page = createLocalPagination(sorted, {
    pageSize: 10,
    onPageSizeChange: () => {},
  });
  const onSort = (key: SortKey, desc: boolean) => {
    setSort({ key, desc });
    page.reset();
  };

  const columns = (): Column<StockLine, SortKey>[] => [
    {
      c: { key: 'code' },
      sortKey: 'code',
      header: () => 'Code',
      ...getCellDefinition<StockLine>('code'),
    },
    {
      c: { key: 'name' },
      sortKey: 'name',
      header: () => 'Name',
      ...getCellDefinition<StockLine>('name'),
    },
    {
      c: { key: 'status' },
      sortKey: 'status',
      header: () => 'Status',
      cell: info => <StatusCell status={info.getValue<StockStatus>()} />,
    },
    {
      c: { key: 'quantity' },
      sortKey: 'quantity',
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
      size: remToPx(6),
    },
    {
      c: { key: 'packSize' },
      sortKey: 'packSize',
      header: () => 'Pack size',
      ...getCellDefinition<StockLine>('packSize'),
    },
    {
      c: { key: 'total' },
      sortKey: 'total',
      header: () => 'Total',
      ...getCellDefinition<StockLine>('total'),
    },
    {
      c: { key: 'expiryDate' },
      sortKey: 'expiryDate',
      header: () => 'Expiry',
      ...getCellDefinition<StockLine>('expiryDate'),
    },
    {
      c: { key: 'comment' },
      header: () => <CommentHeader />,
      ...getCellDefinition<StockLine>('comment'),
    },
  ];

  return (
    <DataTable
      columns={columns()}
      rows={page.rows()}
      rowKey={r => r.id}
      // Filters live in the table's own toolbar (ui-standards § tables →
      // filtering); the page owns the filter state, like a real list.
      filters={
        <FilterBar
          filters={FILTER_FIELDS}
          filter={filter()}
          onChange={onFilterChange}
        />
      }
      sort={sort()}
      onSort={onSort}
      enableSelection
      selectedIds={selectedIds()}
      onSelectionChange={setSelectedIds}
      selectionActions={
        <Button variant="danger" icon={<TrashIcon />}>
          Delete
        </Button>
      }
      config={config()}
      setConfig={setConfig}
      configIsDefault={configIsDefault()}
      emptyMessage="No items"
      pagination={page.pagination()}
    />
  );
};

// Row states & background tints (table view only). Two rows are pre-selected
// so the verified (green) and warning (amber) tints show on load; discontinued
// rows are disabled (grey) always. Selecting / deselecting shows the gating —
// verified / warning are white until selected.
const RowStatesDemo = () => {
  // Stands in for a "this record is read-only / locked" fact (a real page reads
  // its own flag). Read-only wins over status → disabled: grey, always.
  const readOnly = new Set(['sl-6']);
  const [selectedIds, setSelectedIds] = createSignal<string[]>([
    'sl-1',
    'sl-2',
    'sl-3',
  ]);
  // Only here to power the card⇄table toggle below (the view control needs a
  // setConfig to persist the choice into) — this demo's point is the states,
  // not table configuration.
  const { config, setConfig } = createViewConfig('table');
  const columns = (): Column<StockLine, SortKey>[] => [
    {
      c: { key: 'code' },
      header: () => 'Code',
      ...getCellDefinition<StockLine>('code'),
    },
    {
      c: { key: 'name' },
      header: () => 'Name',
      ...getCellDefinition<StockLine>('name'),
      // A lock marks the read-only row, so its always-grey disabled tint reads
      // as "locked", not broken. The glyph inherits the cell's muted colour.
      cell: info => {
        const row = info.row.original;
        return (
          <span
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: 'var(--space-2)',
            }}
          >
            <Show when={readOnly.has(row.id)}>
              <LockIcon />
            </Show>
            {row.name}
          </span>
        );
      },
    },
    {
      c: { key: 'status' },
      header: () => 'Status',
      cell: info => <StatusCell status={info.getValue<StockStatus>()} />,
    },
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
      size: remToPx(6),
    },
  ];
  return (
    <DataTable
      columns={columns()}
      rows={DATA.slice(0, 6)}
      rowKey={r => r.id}
      enableSelection
      selectedIds={selectedIds()}
      onSelectionChange={setSelectedIds}
      // Flip to cards to see the one state a CARD carries: `disabled` mutes the
      // card box (its own fill token, legible against both the card list and an
      // editable card, in either theme). The selection-gated pair has no card
      // treatment — a card has no row background to tint.
      showCardToggle
      config={config()}
      setConfig={setConfig}
      // The page's ONLY job: map each row to a state. Read-only wins (→
      // disabled, grey always); else active → verified, onHold → warning;
      // anything else — discontinued here — stays plain, so it takes the
      // default blue when selected. The DataTable owns the tints, the
      // selection-gating and the replaces-blue rule.
      rowState={row =>
        readOnly.has(row.id)
          ? 'disabled'
          : row.status === 'active'
            ? 'verified'
            : row.status === 'onHold'
              ? 'warning'
              : undefined
      }
    />
  );
};

// Cell errors (meta.cellTone): an error about ONE field of a line rings that
// field's cell — here the quantity of a line that would take stock below zero
// — and the cell states it in words beneath the value. One predicate drives
// both. The button clears and re-stamps the errors, as a page does when the
// server answers again: the ring takes no room; only the message adds a line.
const CellErrorsDemo = () => {
  const [stamped, setStamped] = createSignal(true);
  const quantityError = (row: StockLine) =>
    stamped() && (row.id === 'sl-2' || row.id === 'sl-3');
  const { config, setConfig } = createViewConfig('table');
  const columns = (): Column<StockLine, SortKey>[] => [
    {
      c: { key: 'code' },
      header: () => 'Code',
      ...getCellDefinition<StockLine>('code'),
    },
    {
      c: { key: 'name' },
      header: () => 'Name',
      ...getCellDefinition<StockLine>('name', { headerPosition: 'primary' }),
    },
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>({
        cellTone: (row: StockLine) =>
          quantityError(row) ? 'error' : undefined,
      }),
      size: remToPx(8),
      // The number, and the error in words beneath it: the cell's own
      // alignment places both, at the end in table view (a number column)
      // and at the start on a card.
      cell: info => (
        <>
          {info.row.original.quantity}
          <Show when={quantityError(info.row.original)}>
            <span
              style={{
                display: 'block',
                color: 'var(--error-main)',
                'font-size': 'var(--text-xs)',
                'white-space': 'normal',
              }}
            >
              Would take stock below zero
            </span>
          </Show>
        </>
      ),
    },
  ];
  return (
    <Stack gap="md">
      <div>
        <Button variant="secondary" onClick={() => setStamped(on => !on)}>
          {stamped() ? 'Clear the errors' : 'Stamp the errors'}
        </Button>
      </div>
      <DataTable
        columns={columns()}
        rows={DATA.slice(0, 4)}
        rowKey={r => r.id}
        showCardToggle
        config={config()}
        setConfig={setConfig}
      />
    </Stack>
  );
};

// ============================================================================
// § The card model
// ============================================================================

// An editor table: every cell an in-place control, top-aligned (cellAlign
// "start") so a field's validation message hangs below it without lifting it
// out of line with its neighbours — Line 2's quantity is over the limit to
// show it. The row number and the delete button are shorter than the inputs,
// so they take meta.controlLine: held to one input's height, they centre on
// the inputs' line instead of riding the top of their cells. Fields edit in
// place (the line array keeps its reference, so no cell remounts and focus
// stays); a delete replaces the array, which is what rebuilds the rows.
interface EditorLine {
  id: string;
  label: string;
  quantity: number | undefined;
}

const EditorTableDemo = () => {
  const [state, setState] = createStore<{ lines: EditorLine[] }>({
    lines: [
      { id: 'e1', label: 'Line 1', quantity: 40 },
      { id: 'e2', label: 'Line 2', quantity: 250 },
      { id: 'e3', label: 'Line 3', quantity: 60 },
    ],
  });
  const indexOf = (id: string) => state.lines.findIndex(l => l.id === id);
  const columns = (): Column<EditorLine, never>[] => [
    {
      c: { id: 'number' },
      header: () => '#',
      meta: { align: 'right', controlLine: true, hideFromColumnSettings: true },
      size: remToPx(3),
      cell: info => info.row.index + 1,
    },
    {
      c: { key: 'label' },
      header: () => 'Label',
      meta: { hideFromColumnSettings: true },
      cell: info => (
        <TextField
          label="Label"
          hideLabel
          size="small"
          value={info.row.original.label}
          onInput={e =>
            setState(
              'lines',
              indexOf(info.row.original.id),
              'label',
              e.currentTarget.value
            )
          }
        />
      ),
    },
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      meta: { hideFromColumnSettings: true },
      cell: info => (
        <NumberField
          label="Quantity"
          hideLabel
          size="small"
          min={0}
          value={info.row.original.quantity}
          error={
            (info.row.original.quantity ?? 0) > 100 ? 'At most 100' : undefined
          }
          onChange={v =>
            setState('lines', indexOf(info.row.original.id), 'quantity', v)
          }
        />
      ),
    },
    {
      c: { id: 'delete' },
      header: () => 'Delete',
      meta: {
        align: 'center',
        controlLine: true,
        hideFromColumnSettings: true,
      },
      size: remToPx(4),
      cell: info => (
        <IconButton
          bordered
          icon={<TrashIcon />}
          label="Delete"
          variant="danger"
          size="small"
          onClick={() =>
            setState('lines', lines =>
              lines.filter(l => l.id !== info.row.original.id)
            )
          }
        />
      ),
    },
  ];
  return (
    <DataTable
      columns={columns()}
      rows={state.lines}
      rowKey={l => l.id}
      showFullScreen={false}
      cellAlign="start"
      emptyMessage="No lines"
    />
  );
};

// Grouped rows and a column rule: a schedule whose doses fall at shared ages.
// The Age column takes meta.groupRows — each age shows once, on the first dose
// at it, and its run's cells join, so a tinted run reads as one block — and
// meta.dividerEnd, which rules it off from the doses it heads.
interface ScheduleDose {
  id: string;
  age: string;
  dose: string;
  due: boolean;
}

const SCHEDULE: ScheduleDose[] = [
  { id: 's1', age: 'At birth', dose: 'BCG', due: false },
  { id: 's2', age: 'At birth', dose: 'Hep B 1', due: false },
  { id: 's3', age: '6 weeks', dose: 'DTP 1', due: true },
  { id: 's4', age: '6 weeks', dose: 'Polio 1', due: true },
  { id: 's5', age: '6 weeks', dose: 'PCV 1', due: true },
  { id: 's6', age: '10 weeks', dose: 'DTP 2', due: false },
];

const GroupedRowsDemo = () => {
  const columns: Column<ScheduleDose, never>[] = [
    {
      c: { key: 'age' },
      header: () => 'Age',
      meta: { groupRows: true, dividerEnd: true },
      size: remToPx(8),
    },
    { c: { key: 'dose' }, header: () => 'Dose', size: remToPx(10) },
    {
      c: { accessor: r => (r.due ? 'Due' : ''), id: 'status' },
      header: () => 'Status',
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={SCHEDULE}
      rowKey={r => r.id}
      rowTint={r => (r.due ? 'unfinished' : undefined)}
      rowAccent={r => (r.due ? 'unfinished' : undefined)}
      showFullScreen={false}
    />
  );
};

// 4 — One list, two renderings: the SAME columns as a working table, plus
// showCardToggle (needs setConfig). The name declares itself the card title
// and the status a badge; flip the toolbar toggle and the identical Column[]
// renders as cards. Starts in table view so the flip is the demo.
const CardToggleDemo = () => {
  const { config, setConfig } = createViewConfig('table');
  const columns = (): Column<StockLine, SortKey>[] => [
    namePrimaryCol(),
    statusBadgeCol(),
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
    },
    {
      c: { key: 'packSize' },
      header: () => 'Pack size',
      ...getCellDefinition<StockLine>('packSize'),
    },
    {
      c: { key: 'expiryDate' },
      header: () => 'Expiry',
      ...getCellDefinition<StockLine>('expiryDate'),
    },
  ];
  return (
    <DataTable
      columns={columns()}
      rows={DATA.slice(0, 6)}
      rowKey={r => r.id}
      showCardToggle
      config={config()}
      setConfig={setConfig}
    />
  );
};

// 5 — Card anatomy: the header (inline-start `primary` title + inline-end
// `badge`, both unlabelled) divided by a hairline from the body, whose cells
// are labelled by default (LabelledValue: label above value). Card-only view
// here (config.viewMode 'card', no toggle) so the card is the whole subject.
const CardAnatomyDemo = () => {
  const columns = (): Column<StockLine, SortKey>[] => [
    namePrimaryCol(),
    statusBadgeCol(),
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
    },
    {
      c: { key: 'packSize' },
      header: () => 'Pack size',
      ...getCellDefinition<StockLine>('packSize'),
    },
    {
      c: { key: 'expiryDate' },
      header: () => 'Expiry',
      ...getCellDefinition<StockLine>('expiryDate'),
    },
    {
      c: { key: 'total' },
      header: () => 'Total',
      ...getCellDefinition<StockLine>('total'),
    },
  ];
  return (
    <DataTable
      columns={columns()}
      rows={DATA.slice(0, 3)}
      rowKey={r => r.id}
      config={{ viewMode: 'card' }}
    />
  );
};

// 6 — Body groups & panels: the body renders the default (ungrouped) group
// first, then each declared group in cardGroups order. A column joins one with
// `cardGroup`; the group's `panel: true` boxes its fields in a captioned tinted
// zone (good for wide cards).
const CardGroupsDemo = () => {
  const columns = (): Column<StockLine, SortKey, GroupKey>[] => [
    namePrimaryCol(),
    statusBadgeCol(),
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
    },
    {
      c: { key: 'total' },
      header: () => 'Total',
      ...getCellDefinition<StockLine>('total'),
    },
    {
      c: { key: 'packSize' },
      header: () => 'Pack size',
      cardGroup: 'details',
      ...getCellDefinition<StockLine>('packSize'),
    },
    {
      c: { key: 'expiryDate' },
      header: () => 'Expiry',
      cardGroup: 'details',
      ...getCellDefinition<StockLine>('expiryDate'),
    },
    {
      c: { key: 'comment' },
      header: () => <CommentHeader />,
      cardGroup: 'details',
      ...getCellDefinition<StockLine>('comment'),
    },
  ];
  return (
    <DataTable
      columns={columns()}
      cardGroups={CARD_GROUPS_DETAILS}
      rows={DATA.slice(0, 3)}
      rowKey={r => r.id}
      config={{ viewMode: 'card' }}
    />
  );
};

// 7 — Disclosure ("More details"): a group with `disclosure: 'closed'` wraps
// its fields in a collapsed accordion — secondary content, reachable but
// out of the way. `disclosurePreview` shows a row-specific summary (here
// the total) beside the header while collapsed. Primary vs secondary
// content is just: no disclosure vs disclosure 'closed'.
const CardDisclosureDemo = () => {
  const columns = (): Column<StockLine, SortKey, GroupKey>[] => [
    namePrimaryCol(),
    statusBadgeCol(),
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
    },
    {
      c: { key: 'packSize' },
      header: () => 'Pack size',
      ...getCellDefinition<StockLine>('packSize'),
    },
    {
      c: { key: 'expiryDate' },
      header: () => 'Expiry',
      cardGroup: 'more',
      ...getCellDefinition<StockLine>('expiryDate'),
    },
    {
      c: { key: 'total' },
      header: () => 'Total',
      cardGroup: 'more',
      ...getCellDefinition<StockLine>('total'),
    },
    {
      c: { key: 'comment' },
      header: () => <CommentHeader />,
      cardGroup: 'more',
      ...getCellDefinition<StockLine>('comment'),
    },
  ];
  return (
    <DataTable
      columns={columns()}
      cardGroups={CARD_GROUPS_MORE}
      rows={DATA.slice(0, 3)}
      rowKey={r => r.id}
      config={{ viewMode: 'card' }}
    />
  );
};

// 8 — Fields that differ by view. Two recipes at once: (a) "one value, two
// faces" — the code is a plain Code column in TABLE view (hideOnCard) and a
// second, card-only `primary` cell rendered as "#CODE" in CARD view
// (hideOnTable), distinct ids so TanStack doesn't collide; (b) a card-only
// editable field — a Note input that only exists on the card (hideOnTable),
// sitting alongside the read-only labelled values. Toggle to compare the faces.
const CardAdvancedDemo = () => {
  const { config, setConfig } = createViewConfig('card');
  const [notes, setNotes] = createStore<Record<string, string>>(
    Object.fromEntries(DATA.slice(0, 3).map(r => [r.id, r.comment ?? '']))
  );
  const columns = (): Column<StockLine, SortKey>[] => [
    // Code — TABLE face (a plain Code column, hidden on the card).
    {
      c: { key: 'code' },
      header: () => 'Code',
      ...getCellDefinition<StockLine>('code', {
        hideOnCard: true,
        hideFromColumnSettings: true,
      }),
    },
    // Code — CARD face (a card-only `primary` cell, "#CODE", distinct id).
    {
      c: { id: 'codeCard' },
      header: () => 'Code',
      meta: {
        headerPosition: 'primary',
        hideOnTable: true,
        hideFromColumnSettings: true,
      },
      cell: info => <span>{`#${info.row.original.code}`}</span>,
    },
    namePrimaryCol(),
    statusBadgeCol(),
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
    },
    // A card-only editable field: its header is the label; the input's own
    // label is hidden (kept for a11y). stopPropagation keeps typing off any
    // row click.
    {
      c: { id: 'note' },
      header: () => 'Note',
      meta: { hideOnTable: true },
      cell: info => {
        const row = info.row.original;
        return (
          <TextField
            label="Note"
            hideLabel
            size="small"
            value={notes[row.id]}
            onInput={e => setNotes(row.id, e.currentTarget.value)}
            onClick={e => e.stopPropagation()}
          />
        );
      },
    },
  ];
  return (
    <DataTable
      columns={columns()}
      rows={DATA.slice(0, 3)}
      rowKey={r => r.id}
      showCardToggle
      config={config()}
      setConfig={setConfig}
    />
  );
};

// ============================================================================
// § Assembled
// ============================================================================

// 9 — A list card, assembled: the shape the real List / Detail-table pages ship
// — a title + status badge, a few always-shown facts, and the rest tucked into
// one "More details" disclosure — now with selection and the card⇄table toggle.
// This is the sophisticated end of the same model; the fully wired versions
// over real data are the Pages demos.
const AssembledCardDemo = () => {
  const { config, setConfig } = createViewConfig('card');
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  const columns = (): Column<StockLine, SortKey, GroupKey>[] => [
    namePrimaryCol(),
    statusBadgeCol(),
    {
      c: { key: 'quantity' },
      header: () => 'Quantity',
      ...getNumberCell<StockLine>(),
    },
    {
      c: { key: 'packSize' },
      header: () => 'Pack size',
      ...getCellDefinition<StockLine>('packSize'),
    },
    {
      c: { key: 'expiryDate' },
      header: () => 'Expiry',
      ...getCellDefinition<StockLine>('expiryDate'),
    },
    {
      c: { key: 'total' },
      header: () => 'Total',
      cardGroup: 'more',
      ...getCellDefinition<StockLine>('total'),
    },
    {
      c: { key: 'comment' },
      header: () => <CommentHeader />,
      cardGroup: 'more',
      ...getCellDefinition<StockLine>('comment'),
    },
  ];
  return (
    <DataTable
      columns={columns()}
      cardGroups={CARD_GROUPS_MORE}
      rows={DATA.slice(0, 4)}
      rowKey={r => r.id}
      showCardToggle
      config={config()}
      setConfig={setConfig}
      enableSelection
      selectedIds={selectedIds()}
      onSelectionChange={setSelectedIds}
      onRowClick={() => {}}
    />
  );
};

// ============================================================================
// # A multi-panel card
// ============================================================================

// The richest card: a form-like record whose fields split across boxed,
// captioned "panel" groups — the shape the line-edit modals use (see
// LineEditModal). A small self-contained batch record (the other demos'
// StockLine has no need for these fields); its inputs are editable, buffered in
// a local store.
type Batch = {
  id: string;
  batch: string;
  numberOfPacks: number;
  packSize: number;
  expiryDate: string | null;
  costPrice: number;
  sellPrice: number;
  location: string | null;
  note: string;
};

type BatchGroup = 'batch' | 'pricing' | 'other';

// Three boxed panels: Batch always shown, Pricing / Other collapsed. Each
// carries an icon factory (one node per card, never a shared element).
const BATCH_GROUPS: CardGroup<Batch, BatchGroup>[] = [
  {
    key: 'batch',
    labelKey: 'label.batch',
    icon: () => <StockIcon />,
    panel: true,
  },
  {
    key: 'pricing',
    labelKey: 'label.pricing',
    icon: () => <InfoIcon />,
    panel: true,
    disclosure: 'closed',
  },
  {
    key: 'other',
    labelKey: 'heading.other',
    icon: () => <MessageSquareIcon />,
    panel: true,
    disclosure: 'closed',
  },
];

const BATCH_LOCATIONS = [
  { value: 'A.01', label: 'A.01 · Aisle A · Bay 01' },
  { value: 'COLD.1', label: 'COLD.1 · Cold room · Shelf 1' },
  { value: 'B.11', label: 'B.11 · Aisle B · Bay 11' },
];

// DateField's value is a plain YYYY-MM-DD, so read the instant that
// monthsFromNow returns back to its local day (kept relative to today).
const SAMPLE_BATCHES: Batch[] = [
  {
    id: 'b1',
    batch: 'BN2044',
    numberOfPacks: 12,
    packSize: 100,
    expiryDate: instantToCalendarDate(monthsFromNow(14, 12)),
    costPrice: 3.5,
    sellPrice: 4.73,
    location: 'A.01',
    note: 'Cold chain',
  },
  {
    id: 'b2',
    batch: 'BN3120',
    numberOfPacks: 6,
    packSize: 50,
    expiryDate: instantToCalendarDate(monthsFromNow(2, 8)),
    costPrice: 5.2,
    sellPrice: 7.02,
    location: 'COLD.1',
    note: '',
  },
];

// 10 — A multi-panel card: card-only, editable inputs grouped into panels. Each
// batch is one card, its code the header identity; the body divides into the
// Batch / Pricing / Other panels. Buffered in a local store — editing a field
// never remounts the row (rowKey by id), so focus is kept.
const MultiPanelCardDemo = () => {
  const [batches, setBatches] = createStore<Batch[]>(
    SAMPLE_BATCHES.map(b => ({ ...b }))
  );
  const update = <F extends keyof Batch>(
    id: string,
    field: F,
    value: Batch[F]
  ) => {
    const index = batches.findIndex(b => b.id === id);
    if (index >= 0) setBatches(index, field, value as never);
  };
  const columns = (): Column<Batch, never, BatchGroup>[] => [
    {
      // The card identity — the batch code as a labelled primary header field.
      c: { key: 'batch' },
      header: () => 'Batch',
      meta: {
        headerPosition: 'primary',
        showLabel: true,
        hideFromColumnSettings: true,
      },
      cell: info => {
        const b = info.row.original;
        return (
          <TextField
            label="Batch"
            hideLabel
            size="small"
            width="compact"
            value={b.batch}
            onInput={e => update(b.id, 'batch', e.currentTarget.value)}
          />
        );
      },
    },
    {
      c: { key: 'numberOfPacks' },
      header: () => 'Quantity',
      cardGroup: 'batch',
      cell: info => {
        const b = info.row.original;
        return (
          <NumberField
            label="Quantity"
            hideLabel
            size="small"
            min={0}
            value={b.numberOfPacks}
            onChange={v => update(b.id, 'numberOfPacks', v ?? 0)}
          />
        );
      },
    },
    {
      c: { key: 'packSize' },
      header: () => 'Pack size',
      cardGroup: 'batch',
      cell: info => {
        const b = info.row.original;
        return (
          <NumberField
            label="Pack size"
            hideLabel
            size="small"
            min={0}
            value={b.packSize}
            onChange={v => update(b.id, 'packSize', v ?? 1)}
          />
        );
      },
    },
    {
      c: { key: 'expiryDate' },
      header: () => 'Expiry',
      cardGroup: 'batch',
      cell: info => {
        const b = info.row.original;
        return (
          <DateField
            label="Expiry"
            hideLabel
            value={b.expiryDate}
            onChange={v => update(b.id, 'expiryDate', v)}
          />
        );
      },
    },
    {
      c: { key: 'costPrice' },
      header: () => 'Cost price',
      cardGroup: 'pricing',
      cell: info => {
        const b = info.row.original;
        return (
          <CurrencyField
            label="Cost price"
            hideLabel
            size="small"
            value={b.costPrice}
            onChange={v => update(b.id, 'costPrice', v ?? 0)}
          />
        );
      },
    },
    {
      c: { key: 'sellPrice' },
      header: () => 'Sell price',
      cardGroup: 'pricing',
      cell: info => {
        const b = info.row.original;
        return (
          <CurrencyField
            label="Sell price"
            hideLabel
            size="small"
            value={b.sellPrice}
            onChange={v => update(b.id, 'sellPrice', v ?? 0)}
          />
        );
      },
    },
    {
      c: { key: 'location' },
      header: () => 'Location',
      cardGroup: 'other',
      cell: info => {
        const b = info.row.original;
        return (
          <Select
            label="Location"
            hideLabel
            value={b.location ?? undefined}
            options={BATCH_LOCATIONS}
            onValueChange={v => update(b.id, 'location', v)}
          />
        );
      },
    },
    {
      c: { key: 'note' },
      header: () => 'Note',
      cardGroup: 'other',
      cell: info => {
        const b = info.row.original;
        return (
          <TextField
            label="Note"
            hideLabel
            size="small"
            value={b.note}
            onInput={e => update(b.id, 'note', e.currentTarget.value)}
          />
        );
      },
    },
  ];
  return (
    <DataTable
      columns={columns()}
      cardGroups={BATCH_GROUPS}
      rows={batches}
      rowKey={b => b.id}
      config={{ viewMode: 'card' }}
    />
  );
};

// --- The card anatomy figure
// The nesting the doc draws as ASCII, here as a real nested list (semantics,
// not art). Keep it in step with the Card anatomy demo's actual placement.
const CARD_ANATOMY: AnatomyNode[] = [
  {
    name: 'Card',
    note: 'one row → one card',
    children: [
      {
        name: 'Header',
        note: 'the top row — cells unlabelled by default',
        children: [
          {
            name: 'primary',
            note: "title, inline-start (meta.headerPosition: 'primary')",
          },
          {
            name: 'badge',
            note: "chip/status, inline-end (meta.headerPosition: 'badge')",
          },
        ],
      },
      {
        name: 'Body',
        note: 'below the hairline — cells labelled by default',
        children: [
          {
            name: 'default group',
            note: 'ungrouped cells, always shown, rendered first',
          },
          {
            name: 'cardGroup',
            note: 'a declared group, placed in cardGroups order',
            children: [
              { name: 'panel', note: 'box the fields in a tinted zone' },
              {
                name: 'disclosure',
                note: "accordion — 'closed' = secondary content",
              },
            ],
          },
        ],
      },
    ],
  },
];

// A standalone Pagination demo — the list footer's pager over a synthetic
// 38-row result. Local signals stand in for the offset/pageSize a real list
// keeps in URL params; a size change resets to the first page.
const PaginationDemo = () => {
  const [offset, setOffset] = createSignal(0);
  const [pageSize, setPageSize] = createSignal(10);
  return (
    <Pagination
      offset={offset()}
      pageSize={pageSize()}
      // Enough pages to show what the pager does with a long set: a window
      // around the current page, an ellipsis for each break, and the number
      // box behind it.
      total={380}
      onOffsetChange={setOffset}
      onPageSizeChange={size => {
        setPageSize(size);
        setOffset(0);
      }}
    />
  );
};

// The `conditional` footer's two states, each over a fixed row count so the
// state is the thing on show: 8 rows (one page) renders nothing at all — its
// label stands alone and the space goes to the table — while 38 rows brings the
// bar. Paging within the second stays on the bar: the row count decides the
// state, not where you are in it. The third demo is the same bar with `inBar`,
// the face a detail view's status footer hosts.
const ConditionalPaginationDemo = () => {
  const [offset, setOffset] = createSignal(0);
  return (
    <Stack gap="md">
      <div>
        <Text variant="subtitle">8 rows (one page) — no footer</Text>
        <Pagination
          offset={0}
          pageSize={20}
          total={8}
          onOffsetChange={() => {}}
          onPageSizeChange={() => {}}
        />
      </div>
      <div>
        <Text variant="subtitle">38 rows — the bar</Text>
        <Pagination
          offset={offset()}
          pageSize={20}
          total={38}
          onOffsetChange={setOffset}
          onPageSizeChange={() => setOffset(0)}
        />
      </div>
      <div>
        <Text variant="subtitle">
          38 rows, inBar — sized to its cluster, for a shared bar
        </Text>
        <Pagination
          offset={offset()}
          pageSize={20}
          total={38}
          inBar
          onOffsetChange={setOffset}
          onPageSizeChange={() => setOffset(0)}
        />
      </div>
    </Stack>
  );
};

// The pager with no total: a search over a large register can't afford to
// count every match, so it fetches one row past the page and passes `more`.
// The face is Previous · the pages so far · Next; Next is live while `more`
// holds. Here the "server" has 4 pages.
const NoTotalPaginationDemo = () => {
  const [offset, setOffset] = createSignal(0);
  const pageSize = 20;
  return (
    <Pagination
      offset={offset()}
      pageSize={pageSize}
      more={offset() < pageSize * 3}
      onOffsetChange={setOffset}
    />
  );
};

// An empty table two ways: the full empty state (illustration + "Nothing
// here"), which suits a screen's own list, and `emptyGraphic={false}` — the
// message alone, at a line's height, for a table among other content such as
// a dialog's search results.
const EmptyTablesDemo = () => {
  const columns: Column<StockLine, SortKey>[] = [
    { c: { key: 'code' }, header: () => 'Code' },
    { c: { key: 'name' }, header: () => 'Name' },
    { c: { key: 'quantity' }, header: () => 'Quantity' },
  ];
  return (
    <Stack gap="md">
      <div>
        <Text variant="subtitle">The full empty state</Text>
        <DataTable
          columns={columns}
          rows={[]}
          rowKey={r => r.id}
          showFullScreen={false}
          emptyMessage="No items"
        />
      </div>
      <div>
        <Text variant="subtitle">emptyGraphic=&#123;false&#125;</Text>
        <DataTable
          columns={columns}
          rows={[]}
          rowKey={r => r.id}
          showFullScreen={false}
          emptyGraphic={false}
          emptyMessage="No matching items"
          empty={<Button variant="ghost">Create a new one</Button>}
        />
      </div>
    </Stack>
  );
};

// Mask the shell's full-screen context for this teaching page so every demo
// table's full-screen button falls back to DataTable's standalone path — a
// fixed, viewport-covering overlay (its `.fullScreen` rule) — instead of the
// real app's chrome-hiding mode. That mode needs the table to be the
// flex-grow child of a Page/fillBody region, so it fills the viewport as the
// menu/footer/header hide; here every table is boxed in a DashboardCard
// within a centred, scrolling column, so chrome-hiding would leave the
// tables their boxed size. The overlay isn't the real behaviour, but it
// gives the narrow card demos room when toggled to a table.
export const tableCardMetadata: PageMetadata = {
  id: 'table-card',
  title: 'Table & Card',
  searchTerms: ['data table', 'list', 'rows', 'columns'],
  items: [
    {
      id: 'table-card-basics',
      title: 'Table basics',
      searchTerms: [
        'cell',
        'column',
        'width',
        'row states',
        'tint',
        'grouped rows',
        'column rule',
      ],
    },
    {
      id: 'table-card-proportion',
      title: 'Proportion (fullness) cell',
      searchTerms: [
        'bar',
        'capacity',
        'volume used',
        'percentage',
        'over capacity',
        'progress',
      ],
    },
    {
      id: 'table-card-pagination',
      title: 'Pagination',
      searchTerms: ['pager', 'page', 'rows per page', 'offset', 'footer'],
    },
    {
      id: 'table-card-empty',
      title: 'Empty tables',
      searchTerms: ['empty state', 'nothing here', 'no results', 'no rows'],
    },
    {
      id: 'table-card-row-drag',
      title: 'Dragging rows',
      searchTerms: ['reorder', 'drag', 'grip', 'handle', 'move', 'sort order'],
    },
    {
      id: 'table-card-model',
      title: 'Card model',
      searchTerms: ['anatomy', 'disclosure', 'panel', 'body groups'],
    },
    {
      id: 'table-card-assembled',
      title: 'Assembled',
      searchTerms: ['list card', 'multi panel', 'example'],
    },
  ],
};

export const TableCardShowcase = () => (
  <ShellFullScreenContext.Provider value={undefined}>
    <ContentContainer size="wide" align="start">
      <Stack gap="lg">
        <SectionTOC page={tableCardMetadata} />
        <Intro>
          <strong>One column list, two renderings.</strong> The shared{' '}
          <code>DataTable</code> renders a list of records as a <em>table</em>{' '}
          (rows × columns) or as a <em>card list</em> (one card per row) from a
          single <code>Column[]</code> — each column decides, per view, whether
          it appears and where. This page walks that model up from the simplest
          three-prop table to a sophisticated card. The two <em>assembled</em>{' '}
          results, wired over real data, are the Pages demos (
          <a href="#/showcase/table">List page</a>,{' '}
          <a href="#/showcase/detail-table">Detail table page</a>); the full
          field reference is <code>docs/CARD_TABLE_MODEL.md</code> (
          <code>docs/CELL_TYPES.md</code> for the cell presets).
        </Intro>

        <AnatomyTree nodes={CARD_ANATOMY} />

        <Text variant="heading">Tables</Text>

        <DashboardCard
          id="table-card-basics"
          title="Table basics · The simplest table"
        >
          <Lead>
            Three props — <code>columns</code>, <code>rows</code>,{' '}
            <code>rowKey</code>. Each column spells only its identity (
            <code>c</code>) and a <code>header</code>; TanStack renders the
            value as-is over a real semantic <code>&lt;table&gt;</code>.
            Everything after this is one optional prop at a time.
          </Lead>
          <BareTable />
        </DashboardCard>

        <DashboardCard title="Table basics · Cell types & widths">
          <Lead>
            <code>getCellDefinition(key)</code> maps a common column key to its
            cell type — rendering, alignment and a default width in one spread:{' '}
            <code>code</code> (Code), <code>name</code> (the wide Text sink),{' '}
            <code>packSize</code> (Number), <code>total</code> (Currency),{' '}
            <code>expiryDate</code> (red within 3 months) and{' '}
            <code>comment</code> (an icon + popover). A field that{' '}
            <em>isn't</em> a common key — <code>quantity</code> — uses the
            explicit <code>getNumberCell()</code> and sets its own{' '}
            <code>size</code>. Drag a header edge to resize, or double-click it
            to fit the column to its widest content.
          </Lead>
          <CellTypesTable />
        </DashboardCard>

        <DashboardCard
          id="table-card-proportion"
          title="Table basics · Proportion (fullness) cell"
        >
          <Lead>
            One cell type reads its value against a <strong>capacity</strong>:
            the proportion cell (<code>getCellDefinition('volumeUsed')</code>,{' '}
            <code>getProportionCell()</code>) draws a fill sized to used ÷
            capacity. Its column value <em>is</em> that proportion as a
            percentage — whether a proportion is meaningful at all is a domain
            rule, so the vertical computes it and the cell renders what it is
            handed. Above 80% the fill turns amber; over 100% it fills the
            track, stripes, and keeps the true figure — and the tone never
            carries the meaning alone, since the percentage is beside it and the
            near-/ over-capacity state is in visually-hidden text. Row 4 shows a
            real <code>0</code> (an empty bar — a genuine reading), and{' '}
            <em>Bulk store</em>, which has no recorded capacity, divides by zero
            and renders <strong>blank</strong>: nothing to be a proportion of.
          </Lead>
          <ProportionTable />
        </DashboardCard>

        <DashboardCard title="Table basics · A working table">
          <Lead>
            The features a real list ships, each one prop: a filter bar (
            <code>filters</code> — add a Search or Status chip), sortable
            headers (<code>sort</code> / <code>onSort</code>), a selection
            checkbox + action footer (<code>enableSelection</code> /{' '}
            <code>selectionActions</code>), the pager (<code>pagination</code>)
            and the Settings popover (<code>config</code> /{' '}
            <code>setConfig</code> — show/hide, reorder, pin). The page owns the
            state; the table is presentation over the page of rows it's handed.
          </Lead>
          <WorkingTable />
        </DashboardCard>

        <DashboardCard title="Table basics · Row states & tints">
          <Lead>
            Row background tints come from one prop — <code>rowState</code>, a
            function mapping each row to <code>'verified'</code>,{' '}
            <code>'warning'</code>, <code>'disabled'</code> or nothing, from its
            own facts. Here active → verified (green), on hold → warning
            (amber); anything else — discontinued included — stays plain. The
            catch: green / amber are <strong>selection-gated</strong> — a row is
            white until you <strong>select</strong> it, then it tints (or shows
            the default blue if it has no state), the status chip carrying the
            meaning at rest. <code>disabled</code> is the exception: a read-only
            / locked row (greyed, with a lock) is grey <em>always</em>, selected
            or not. Three rows are pre-selected; select or deselect any to watch
            it. <strong>Flip to cards</strong> and <code>disabled</code> is the
            one state that follows: the card box takes a muted fill of its own (
            <code>--table-card-surface-disabled</code>) — a step clear of both
            an editable card and the recessed list behind it, in light and dark
            — because a read-only record must read as one in either rendering.
            The selection-gated pair is stamped on the card row but unstyled: a
            card has no row background to tint. Full rules are in{' '}
            <code>CARD_TABLE_MODEL.md</code>.
          </Lead>
          <RowStatesDemo />
        </DashboardCard>

        <DashboardCard title="Table basics · Cell errors">
          <Lead>
            An error about <em>one field</em> of a line rings that field's cell:{' '}
            <code>meta.cellTone</code>, a function from the row to{' '}
            <code>'error'</code> or nothing, set on the column the error is
            about. The ring is colour, so the cell also says it in words on
            screen, here a short message beneath the value — drive both from one
            predicate. The ring is an outline, so it takes no room; only the
            message adds a line. Flip to cards and the ring goes round the
            value. Full rules are in <code>CARD_TABLE_MODEL.md</code>.
          </Lead>
          <CellErrorsDemo />
        </DashboardCard>

        <DashboardCard title="Table basics · An editor table">
          <Lead>
            A table of in-place controls — a modal's line editor, the vaccine
            course editor's doses — sets <code>cellAlign="start"</code>, so a
            field that grows a validation message beneath it (Line 2's quantity)
            keeps its input level with the rest of the row. Anything{' '}
            <em>shorter</em> than an input would then ride the top of its cell:
            a column of row numbers or row actions opts into{' '}
            <code>meta.controlLine</code>, which holds its content to one
            input's height so it centres on the inputs' line, the way the table
            already centres a checkbox. Table view only; inert in a
            centre-aligned table.
          </Lead>
          <EditorTableDemo />
        </DashboardCard>

        <DashboardCard title="Table basics · Grouped rows and a column rule">
          <Lead>
            A column that heads the rows after it — a schedule's age, a ledger's
            date — takes <code>meta.groupRows</code>: each value shows once, on
            the first row of its run of equal values, and the run's cells join
            with no divider between them, so a row tint runs straight through.
            Runs follow the rows as rendered, sorted and paged; an empty value
            never groups. <code>meta.dividerEnd</code> rules the column off from
            the ones it heads, header to footer, pinned or not. Table view only.
          </Lead>
          <GroupedRowsDemo />
        </DashboardCard>

        <DashboardCard
          id="table-card-pagination"
          title="Table basics · Pagination"
        >
          <Lead>
            The list footer on its own — the same pager the DataTable mounts
            from its <code>pagination</code> prop (in "A working table" above),
            shown standalone. One inline-end cluster: a rows-per-page{' '}
            <code>Select</code> (omit <code>onPageSizeChange</code> to hide it),
            the quiet range "1–10 of 38", then a fixed-slot pager —{' '}
            <code>[1] ‹ [k] › [N]</code> — so nothing shifts as you page. The
            parent owns <code>offset</code>/<code>pageSize</code> (bound for URL
            params); the component is pure presentation over them and resets to
            the first page on a size change. Below 480px the selector and number
            slots collapse to <code>‹ ›</code> + the page position and the
            range.
          </Lead>
          <PaginationDemo />
          <Lead>
            The bar earns its space rather than standing as fixed chrome
            (spec/ui-standards § tables → pagination): it renders only when
            there is somewhere to page to. No rows, or a single page of them,
            and there is nothing here at all — the host drops the footer band
            with it (DataTable does this from <code>paginationState</code>), so
            no empty strip is left behind and the height goes to the rows. A
            detail view goes further and hosts the bar's contents in its status
            footer, where <code>inBar</code> keeps the cluster at its content
            width so a crowded bar wraps it whole.
          </Lead>
          <ConditionalPaginationDemo />
          <Lead>
            A list too costly to count passes <code>more</code> instead of{' '}
            <code>total</code>: it fetches one row past the page, and that row
            says whether there's another. The pager is then Previous · the pages
            so far · Next, with no last page or jump box, since there's no end
            to jump to; a DataTable given such a pager shows no row count in its
            toolbar either.
          </Lead>
          <NoTotalPaginationDemo />
        </DashboardCard>

        <DashboardCard
          id="table-card-empty"
          title="Table basics · Empty tables"
        >
          <Lead>
            With no rows the table keeps its headers and frame, with the empty
            state inside. A screen's own list gets the full one, illustration
            and all; a table among other content — a dialog's search results —
            passes <code>emptyGraphic=&#123;false&#125;</code> for the message
            alone at a line's height. <code>empty</code> adds an action after
            the message in either: a ghost button, no icon, that reads inline.
          </Lead>
          <EmptyTablesDemo />
        </DashboardCard>

        <DashboardCard
          id="table-card-row-drag"
          title="Table basics · Dragging rows"
        >
          <Lead>
            Where a row's place is what's stored, a grip in one of its cells
            drags it: <code>createRowDrag</code> with a{' '}
            <code>RowDragHandle</code>. A press drags at once, by mouse or
            finger; the row in hand follows the pointer and the rows it passes
            make way. Letting go saves the move once, and the rows hold that
            order until the save lands. Escape puts the row back. The grip is
            pointer-only, so the page keeps a keyboard way to move rows of its
            own.
          </Lead>
          <RowDragDemo />
        </DashboardCard>

        <Text variant="heading">Cards</Text>

        <DashboardCard
          id="table-card-model"
          title="Card model · One list, two renderings"
        >
          <Lead>
            The same columns as a working table, plus{' '}
            <code>showCardToggle</code>. The name declares itself the card{' '}
            <em>title</em> (<code>headerPosition: 'primary'</code>) and the
            status a <em>badge</em> (<code>'badge'</code>); flip the toolbar
            toggle and the identical <code>Column[]</code> renders as cards.
            Below 600px the table is <em>always</em> cards and the toggle hides.
          </Lead>
          <CardToggleDemo />
        </DashboardCard>

        {/* The card-first demos are capped to the prose measure (~40rem) so
            each reads as a card, not a full-width band; align start keeps
            their left edge flush with the wide table demos above. */}
        <ContentContainer size="prose" align="start">
          <Stack gap="lg">
            <DashboardCard title="Card model · Card anatomy">
              <Lead>
                A card is a <strong>header</strong> — the <code>primary</code>{' '}
                title inline-start, the <code>badge</code> inline-end, both
                unlabelled — over a hairline, then a <strong>body</strong> whose
                cells are labelled by default (label above value, the same field
                grid a form uses). Match this against the figure at the top of
                the page.
              </Lead>
              <CardAnatomyDemo />
            </DashboardCard>

            <DashboardCard title="Card model · Body groups & panels">
              <Lead>
                The body renders the default (ungrouped) group first, then each
                group declared in <code>cardGroups</code>, in order. A column
                joins one with <code>cardGroup</code>; the group's{' '}
                <code>panel: true</code> boxes its fields in a captioned, tinted
                zone (with an optional <code>icon</code>) — good for wide cards,
                off for small list cards.
              </Lead>
              <CardGroupsDemo />
            </DashboardCard>

            <DashboardCard title="Card model · Disclosure — More details">
              <Lead>
                A group with <code>disclosure: 'closed'</code> wraps its fields
                in a collapsed accordion — secondary content, reachable but out
                of the way. <code>disclosurePreview</code> shows a row-specific
                summary (here the total) beside the header while collapsed.
                Primary vs secondary content is simply: no disclosure vs{' '}
                <code>disclosure: 'closed'</code>.
              </Lead>
              <CardDisclosureDemo />
            </DashboardCard>

            <DashboardCard title="Card model · Fields that differ by view">
              <Lead>
                Two recipes. <strong>One value, two faces</strong>: the code is
                a plain Code column in table view (<code>hideOnCard</code>) and
                a second, card-only <code>primary</code> cell rendered{' '}
                <code>#CODE</code> in card view (<code>hideOnTable</code>) —
                distinct <code>id</code>s so they never collide.{' '}
                <strong>A card-only editable field</strong>: the Note input
                exists only on the card (<code>hideOnTable</code>), sitting
                alongside the read-only labelled values. Toggle to compare the
                faces.
              </Lead>
              <CardAdvancedDemo />
            </DashboardCard>

            <DashboardCard
              id="table-card-assembled"
              title="Assembled · A list card"
            >
              <Lead>
                The shape the real pages ship: a title + status badge, a few
                always-shown facts, and the rest tucked into one "More details"
                disclosure — with selection and the card⇄table toggle. This is
                the sophisticated end of the same model; the fully wired
                versions over real data are the{' '}
                <a href="#/showcase/table">List page</a> and{' '}
                <a href="#/showcase/detail-table">Detail table page</a>.
              </Lead>
              <Note>
                The Columns popover is a table-shaped control — visibility
                toggles apply in card view, but "pin left/right" and moving a
                column between card groups aren't expressible there yet (see the
                doc's Known limitations).
              </Note>
              <AssembledCardDemo />
            </DashboardCard>
          </Stack>
        </ContentContainer>

        {/* The multi-panel card is a form, so it takes the form measure
            (~58rem) — wider than the list cards so its panels' two-column field
            grid has room. */}
        <ContentContainer size="form" align="start">
          <DashboardCard title="Assembled · A multi-panel card">
            <Lead>
              The richest card: a form-like record whose fields split across
              boxed, captioned <strong>panels</strong> — a Batch panel always
              shown, Pricing and Other as collapsed disclosures, each a{' '}
              <code>panel: true</code> <code>cardGroup</code> with its own icon.
              This is the shape the line-edit modals use (open a line on the{' '}
              <a href="#/showcase/detail-table">Detail table page</a>); it earns
              the wider <em>form</em> measure so its two-column field grid has
              room.
            </Lead>
            <MultiPanelCardDemo />
          </DashboardCard>
        </ContentContainer>
      </Stack>
    </ContentContainer>
  </ShellFullScreenContext.Provider>
);
