import {
  children,
  createEffect,
  createMemo,
  createSignal,
  For,
  getOwner,
  Match,
  on,
  onCleanup,
  onMount,
  runWithOwner,
  Show,
  Switch,
} from 'solid-js';
import type { JSX } from 'solid-js';
import { Portal } from 'solid-js/web';
import {
  createSolidTable,
  functionalUpdate,
  getCoreRowModel,
  getGroupedRowModel,
  type Cell,
  type Column as TanColumn,
  type ColumnOrderState,
  type ColumnPinningState,
  type ColumnSizingState,
  type ExpandedState,
  type GroupingState,
  type HeaderContext,
  type Row as TanRow,
  type RowSelectionState,
  type SortingState,
  type Updater,
  type VisibilityState,
} from '@tanstack/solid-table';
import { sortKeyToId, sortIdToKey } from './tableHelpers';
import { renderTemplate } from './renderTemplate';
import { hiddenEdges } from './scrollEdges';
import {
  refetchIndicatorHome,
  showsFullScreenToggle,
  showsToolbarRow,
  type ToolbarInputs,
} from './toolbarState';
import { autoFitWidth } from './autoFitWidth';
import {
  displayedRows,
  groupPositions,
  isRowGrouped,
  NO_GROUP_RUNS,
  type GroupPosition,
} from './rowGroups';
import {
  resolveColumnVisibility,
  SORTING_OPTIONS,
  toColumnDef,
  type CardGroup,
  type Column,
  type SortState,
} from './columnTypes';
import { HeaderCell } from './HeaderCell';
import { TableRow } from './TableRow';
import { createRowFocus } from './createRowFocus';
import { InTableCellContext } from './inTableCell';
import { CardView } from './CardView';
import {
  CONFIG_KEYS,
  type TableConfig,
  type TableConfigKey,
  type ViewMode,
} from './tableConfig';
import { pxToRem, remToPx } from '../../utils/rem';
import { useIsNavOverlay, useIsCompact } from '../../utils/createMediaQuery';
import { isTextEntry } from '../../utils/isTextEntry';
import { useSurfaceActive } from '../../utils/surfaceActive';
import { useFullScreen } from '../../layout/AppShell/shellContext';
import {
  CardViewIcon,
  ChevronsDownIcon,
  CloseIcon,
  Columns3CogIcon,
  GroupItemsIcon,
  MaximiseIcon,
  MinimiseIcon,
  SettingsIcon,
  UngroupItemsIcon,
} from '../../icons';
import { Popover } from '../feedback/Popover';
import { BareCheckbox } from '../inputs/BareCheckbox';
import { EmptyState } from '../feedback/EmptyState';
import { Spinner } from '../feedback/Spinner';
import { Button } from '../buttons/Button';
import { ContentFooter } from '../../layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '../../layout/ContentFooter/ContentFooterActions';
import { ColumnSettings, listedColumnIds } from './ColumnSettings';
import { TableSettings } from './TableSettings';
import { Pagination, type PaginationProps } from './Pagination';
import { paginationState } from './paginationState';
import { scrollTableToTop } from './scrollTableToTop';
import { isRtl, t, tPlural } from '../../../intl';
import { shallowEqual } from '../../../typeHelpers';
import styles from './DataTable.module.css';
import { samePinning, sameRecord } from './stateEquality';
import {
  dragStart,
  fillColumnId,
  resizeMoved,
  type ColumnWidth,
  type ResizeStart,
} from './columnResize';

// The column model
// (Column/ColumnIdentity/toColumnDef/CardGroup/SortState + the ColumnMeta
// augmentation) lives in columnTypes.ts, re-exported here so consumers keep
// importing from './DataTable'. The three render paths (HeaderCell / TableRow /
// CardView) are their own files. What remains in THIS file is the stateful
// table controller.
// What a keyboard user can tab to inside the table's scroll box; when none of
// it is there, the box takes the tab stop itself (syncScrollTabStop).
const FOCUSABLE_INSIDE_SCROLL_BOX =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type {
  CardGroup,
  Column,
  ColumnIdentity,
  SortState,
} from './columnTypes';
export { toColumnDef } from './columnTypes';

// Generic, server-driven data table shared across list pages
// (kdd/explicit-composition treats the data table as its sanctioned
// config-driven exception: N columns × M rows is genuinely tabular, unlike a
// form). Built on TanStack Table; we route as much state handling through it as
// it genuinely owns and extend it type-safely — see kdd/table-state (meta for
// untyped flags like align; a typed field on Column<T,K> for typed ones like
// sortKey; pagination + sort/selection state stay page-owned). The component is
// presentational about *data* — it does not fetch, paginate, or sort rows
// itself; the page hands in the current page of rows already in the order it
// wants (see `manualSorting`).
//
// Ownership: the URL owns sort (the page hands in pre-ordered rows and the
// toggle comes back via onSort); selection and filter state are the page's
// too. Pagination STATE stays page-owned (offset/pageSize/total in the URL).
// What changed with the ui-standards § tables reconciliation is WHERE the
// chrome renders: the table is now the composition root of its own chrome —
// the TOOLBAR (the page-composed filter bar inline-start + the control cluster
// inline-end) and the FOOTER (one bar: the pager by default, swapping to the
// selection action bar while rows are selected) both live inside the table,
// not in the page Header / the Page frame's contentFooter. The page still owns
// every piece of state and composes the variable content (`filters`,
// `selectionActions`); the table owns only the arrangement, the generic
// selection count + Clear, and full screen.
//
// Header interactions: clicking a sortable header sorts. The toolbar controls:
// the Columns popover (show/move/pin/width per column), the Settings popover
// (reset-to-default, save-as-global-default), and full screen.

export type DataTableProps<T, K extends string, G extends string = never> = {
  columns: Column<T, K, G>[];
  rows: T[];
  rowKey: (row: T) => string;

  /**
   * The page-composed filter bar (a <FilterBar …/>), rendered inline-start in
   * the table's toolbar — filters live WITH the table, not the page header
   * (ui-standards § tables → filtering). Filter state stays page-owned
   * (URL-backed); this is a pure render slot.
   */
  filters?: JSX.Element;

  // --- Card groups (optional). How the CARD body is organised: each column's
  // `cardGroup` names a group, and this list declares each group's presentation
  // — icon, panel, disclosure (see CardGroup + CardView). Card-view only; table
  // view ignores it (a page wanting tabbed column subsets renders a table per
  // tab itself). Ungrouped columns form the default group. Omit for a plain
  // (single flat group) card.
  cardGroups?: CardGroup<T, G>[];
  /**
   * Offer the card ⇄ table view toggle in the toolbar (above the compact
   * breakpoint only — below it the table is always card, so no toggle). The
   * chosen view persists via `viewMode` config. Default false: a table with no
   * meaningful card layout stays table-only. Needs `setConfig` to persist.
   */
  showCardToggle?: boolean;

  /** Current sort, or undefined when unsorted. */
  sort?: SortState<K>;
  /**
   * Header click for a sortable column. TanStack computes the next direction
   * (the
   *  asc → desc cycle); the page just records key + desc — e.g. into URL sort
   *  state.
   */
  onSort?: (key: K, desc: boolean) => void;
  /**
   * When set, a row is clickable and calls this — e.g. navigate, or open an
   * edit
   *  modal. Rows get a pointer cursor only when this is set. */
  onRowClick?: (row: T) => void;
  /**
   * Which rows `onRowClick` applies to, where only some open anything — e.g.
   * a plugin row opens its settings editor only when the plugin ships one
   * (spec/plugin-management S1). A row this answers false for gets no pointer
   * cue, no click and no Enter-to-open: it reads as the inert row it is.
   * Omitted, every row is clickable whenever `onRowClick` is set.
   */
  rowClickable?: (row: T) => boolean;
  /**
   * The address a clickable row opens — set it on every table whose rows
   * navigate, so a row can be opened in a new tab like any link: right-click →
   * "Open link in new tab" / "Copy link address", Cmd/Ctrl-click,
   * middle-click (#271). Router-space, the same path `onRowClick` hands
   * `navigate()`; the mount is added for the link (RowLink).
   *
   * A link, not a second way to open the row: a plain click still runs
   * `onRowClick`, so its guards and side effects are untouched, and a
   * modified click never does — the browser opens the link elsewhere, or, on
   * a control the link can't reach, nothing happens. Rows that
   * open a modal have no address and leave this unset; a row it answers
   * undefined for, or that isn't clickable, gets no link.
   */
  rowHref?: (row: T) => string | undefined;
  /**
   * Arrow-key row navigation: `ArrowDown`/`ArrowUp` move a row highlight
   * (clamped at the ends, scrolled into view), `Enter` opens the highlighted
   * row through the SAME `onRowClick` a mouse click uses, `Escape` clears the
   * highlight (spec/keyboard KB-N1/KB-E5, OMS-REG-KBD-02.27–.31; issue #1006).
   *
   * DEFAULTS to whether `onRowClick` is set, so every list table answers the
   * arrows without its page opting in — a table whose rows open nothing has
   * nothing for `Enter` to do, and a highlight there would promise an action it
   * cannot perform. Pass `false` to opt a clickable table out (nothing does
   * today), or `true` to give a non-clickable one the highlight.
   *
   * The table also SEEDS itself once its first rows land (KB-F1: "a list screen
   * seeds its table, making arrow-key row navigation available immediately"),
   * which is what makes the arrows work on arrival without a click — see
   * `seedKeyboard` below for the three things it yields to.
   */
  rowNavigation?: boolean;
  /**
   * Semantic row state (ui-standards § tables row states), derived by the
   * page from the record's own facts — 'disabled' from the vertical's
   * editability gate (read-only records, e.g. SHIPPED+ shipments),
   * 'verified'/'warning' only where the domain has such a fact. One state
   * per row, never stacked. Unselected rows stay WHITE — the badge alone
   * carries the state; 'verified'/'warning' tint only while the row is
   * SELECTED, replacing the selection blue (Carl 2026-07-24, confirmed
   * against the spec demo's behaviour). 'disabled' is the exception:
   * grey fill + muted text always. Every tint restates a fact a badge in
   * the row already shows (never colour alone). Stamps data-row-state on
   * the row, styled in CSS.
   */
  rowState?: (row: T) => 'verified' | 'warning' | 'disabled' | undefined;
  /**
   * Semantic text tone for matching rows: 'info' for lines awaiting an action
   * (in practice via cardTone, on a placeholder card's title — table rows mark
   * placeholder / uncounted lines with rowTint + rowAccent 'unfinished', never
   * text colour), 'warning' for a line needing attention
   * before it can proceed (a held batch on an outbound line), 'error' for a
   * line in an error state (expired stock; a server-refused bulk line).
   * Stamps data-tone on the row, mapped to palette tokens in CSS: table view
   * paints the whole row's text, card view the card's identity title plus,
   * for warning/error, a tinted border + faint shadow. Semantic names only,
   * never colours — and never colour alone: the tone restates a fact some
   * cell already states in words.
   */
  rowTone?: (row: T) => 'info' | 'warning' | 'error' | undefined;
  /**
   * Card-only tone override: when set, CARD view takes its tone (the tinted
   * identity title) from this instead of rowTone, and rowTone is free to
   * stay unset — for a page whose table view must NOT colour row text
   * (outbound's status-tinted tables, D111) but whose cards keep the tone
   * treatment. Same vocabulary and CSS as rowTone's card half.
   */
  cardTone?: (row: T) => 'info' | 'warning' | 'error' | undefined;
  /**
   * Semantic record-STATUS background tint, always on (unlike the rowState
   * tints, which show only while selected): 'success' for a satisfied row
   * (an outbound line with stock allocated), 'error' for an error-state row
   * (expired stock), 'warning' for a row needing attention (a held batch).
   * One tint per row — the page encodes its own precedence. Table view only
   * (cards carry status via cardTone + badges); stamps data-tint on the row,
   * mapped to palette tokens in CSS; selection deepens the tint. Never
   * colour alone: the tint restates a fact a cell states in words
   * (spec D111).
   */
  rowTint?: (
    row: T
  ) => 'unfinished' | 'success' | 'warning' | 'error' | undefined;
  /**
   * Semantic LEFT-EDGE accent: a solid bar down the row's leading edge,
   * marking the rows that still need work in a list the user is working
   * through (an outbound line with nothing issued yet). Same tone vocabulary
   * as rowTint and normally paired with it — the tint colours the whole row,
   * the bar makes a half-finished list legible from across the room while the
   * eye runs down one edge. Table view only (cards carry status via cardTone +
   * badges); stamps data-accent on the row, drawn in CSS on the leading cell
   * as an overlay, so an accented row is exactly as wide as an unaccented one
   * and nothing shifts sideways when a row flips state. Never colour alone:
   * a cell or badge in the row states the same fact in words.
   */
  rowAccent?: (
    row: T
  ) => 'unfinished' | 'success' | 'warning' | 'error' | undefined;
  /**
   * The data is being fetched. Drives the loading treatment so a slow fetch
   * never flashes the empty state (issues #160/#196): with NO rows yet
   * (initial load) a centred spinner replaces the empty state; with rows
   * already showing (a refetch on filter/sort/page — kept via
   * keepPreviousData) the rows stay put and a small spinner appears in the
   * toolbar (inline-start). Pass the resource's `.loading` (a non-suspending
   * read — do NOT wrap a refetching list in Suspense, which would remount the
   * table; see kdd/solid-reactivity-pitfalls).
   */
  loading?: boolean;
  /** Message shown (as the empty-state body) when there are no rows. */
  emptyMessage?: string;
  /** Heading over the empty-state message (the shared default when absent). */
  emptyTitle?: string;
  /**
   * Optional call-to-action rendered BELOW the empty message (inside the
   * "nothing here" empty state), e.g. a "New stocktake" / "Add item" button.
   * Shown in both table and card views when there are no rows.
   */
  empty?: JSX.Element;
  /**
   * A page of its own in place of the table, its header row included, while
   * there are no rows and nothing is loading: for a list whose empty state
   * explains how to start (the tender's Items tab). The toolbar stays, and its
   * icon controls keep their room without showing, so an action in the
   * toolbar's filter slot sits where it will be once there are rows. Pass it
   * only while the list holds nothing at all; a list filtered to nothing
   * keeps the table and its empty state. The one exception to the headers-stay
   * rule (ui-standards › tables § empty & loading).
   */
  emptyPage?: JSX.Element;
  /**
   * Show the empty state's illustration and "Nothing here" heading. Default
   * true. Pass false for a table that sits among other content — a dialog's
   * search results — where the full empty state would dwarf it; the message
   * (and `empty`) still show, under the column headers.
   */
  emptyGraphic?: boolean;
  /**
   * Show the full-screen toggle in the control bar. Default true, except
   * inside a `<Dialog>`, where it defaults to false: full screen is a
   * shell-level mode, so from a dialog it would resize the page behind it, not
   * the table (#2768). Pass false where else full screen makes no sense. The
   * card-switch + column-settings controls are unaffected.
   */
  showFullScreen?: boolean;
  /**
   * Show the row count a paginated table puts in its toolbar. Default true;
   * pass false where the surface around the table already gives the count,
   * so it isn't shown twice.
   */
  showRowCount?: boolean;
  /**
   * Where body-cell content sits in the row's block axis. Default `center`,
   * which is right for a table of values: a cell that wraps to two lines
   * centres as a block against its single-line neighbours.
   *
   * `start` is for a table of IN-PLACE EDITORS whose cells can grow a
   * validation message beneath the control. Centred, that growth pushes the
   * cell's own input UP while its neighbours stay put, so a row of controls
   * stops lining up at the moment one of them is wrong — the state where
   * alignment matters most. Top-aligned, the controls hold their place and the
   * message hangs below them. A row with nothing to report looks the same
   * either way, every cell holding one control of the same height — the small
   * input height, which is the line the table centres a SHORTER control on:
   * a checkbox in a cell (the selection column's included) takes the
   * difference as block margin rather than riding the top of its cell.
   */
  cellAlign?: 'center' | 'start';
  /**
   * Render the toolbar's CONTROL CLUSTER (view toggle · Columns · Settings ·
   * full screen) into this element instead of the table's own toolbar row — for
   * a host that already has a chrome row of its own and shouldn't pay a second
   * one. The line-editor modals use it to lift the controls onto the dialog's
   * header beside "Add batch"; without it the toolbar spends a whole row on
   * three icons a few pixels above the cards.
   *
   * The controls stay part of THIS table (same reactive owner, same popovers) —
   * they're only painted elsewhere, via a Portal. With no filters to show, the
   * toolbar row then renders nothing at all.
   *
   * Pass the element from a `ref` SIGNAL (`ref={setSlot}` … `controlsMount={
   * slot()}`), not a plain variable: the mount point attaches after this table
   * first renders, so a non-reactive read is `undefined` forever.
   */
  controlsMount?: HTMLElement;

  /**
   * Minimum height, in rem, for the table (its `.root`). Without it the table's
   * `min-block-size` is 0 — correct for a fill-the-page list, but in a flex
   * column that can be squeezed (a table inside a modal body), a short viewport
   * collapses the table toward nothing. Set this so the table keeps at least
   * this height and its scrolling ancestor (the dialog body) scrolls instead of
   * the table vanishing. Opt-in: unset keeps the min-block-size:0 default.
   */
  minBodyRem?: number;

  // --- Row selection, owned by the page. ---
  /**
   * Show the leading checkbox column (the multi-select affordance,
   * ui-standards § tables → selection). Pair with selectedIds +
   * onSelectionChange.
   */
  enableSelection?: boolean;
  /**
   * The selected rows, by rowKey. Selected rows carry the brand tint in both
   * views.
   *
   * Valid WITHOUT `enableSelection` too: a master-detail table where the row
   * click reveals that row's detail beside/below it passes the clicked row's
   * key here, so the row the detail belongs to stays marked. No checkbox
   * column is drawn — the tint is the whole affordance, and nothing is
   * toggleable, so the page keeps sole control of what's current (the repack
   * modal's history table, issue #794).
   */
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  /**
   * Render the selection column but with every checkbox DISABLED (the
   * select-all and every row). The column stays visible so the affordance
   * reads as present-but-blocked rather than absent — used where selection is
   * structurally unavailable (e.g. a program internal order whose line set is
   * fixed), not merely empty. No row can be toggled while set.
   */
  selectionDisabled?: boolean;
  /**
   * The page's bulk actions for the selection action bar (gated buttons —
   * Delete, Duplicate, …). While rows are selected, the table's footer swaps
   * from the pager to "N selected" + these + Clear (ui-standards § tables →
   * pagination: one footer bar shared by pagination and the selection zone;
   * OMS swaps the whole bar). Explicit page-composed JSX
   * (kdd/explicit-composition) — the table adds only the generic count +
   * Clear. Omit while a page still renders its own selection footer (the
   * pre-reconciliation composition): the table's footer then always shows the
   * pager.
   */
  selectionActions?: JSX.Element;

  // --- Column config (order/sizing/pinning/visibility), owned by the page. ---
  // Controlled exactly like sort/selection (kdd/table-state): the page
  // resolves the layers (default → global → user) into ONE `config` (see
  // createTableConfig) and this table mirrors it into TanStack state; a
  // column-state change calls setConfig with the RESOLVED next value for that
  // one field (this table applies TanStack's functional updater against the
  // current config first — see below — so the page just receives a value, like
  // onSort). Both optional — omit them and the table just uses TanStack's own
  // defaults from `columns`.
  config?: TableConfig;
  setConfig?: <K extends TableConfigKey>(key: K, value: TableConfig[K]) => void;
  // Save the current layout as the shared install-wide default, surfaced in the
  // Settings popover. The HOST owns the gate (central server +
  // EDIT_CENTRAL_DATA — kept out of this generic table): pass the callback only
  // when the current user may save, omit it otherwise and the action isn't
  // offered. Resolves true on success / false on failure (the panel reflects it
  // inline).
  onSaveGlobalDefault?: () => Promise<boolean>;
  /**
   * Why the offered save-as-global-default can't be used — the user lacks
   * the permission. Set, the control stays in the Settings popover, disabled,
   * with this reason beside it.
   */
  saveGlobalDefaultReason?: string | undefined;
  /**
   * The table's layout currently equals its default (no user-layer
   * overrides) — disables the Settings popover's "Reset table to default"
   * (visible but disabled at default, ui-standards § tables → column
   * management). Supplied by the page's config controller (createTableConfig's
   * isConfigDefault, which owns the layers — the table only sees the resolved
   * config, so it can't derive this itself). Omit and Reset stays enabled (a
   * no-op reset at default is harmless).
   */
  configIsDefault?: boolean;

  /**
   * Lay out at CONTENT height instead of owning a scroll box: the table grows
   * to fit its rows and whatever scroller the host provides scrolls it — one
   * scroller for the rows and anything the host puts beside them in it,
   * instead of a box inside a box.
   *
   * Card view only, and deliberately: a row-view table scrolls HORIZONTALLY in
   * that same box (20 columns is normal here), and CSS cannot give one axis
   * `auto` while the other is `visible` — asking for it silently makes both
   * scroll. So in row view the table keeps its box, whatever this says.
   */
  fitContent?: boolean;

  /**
   * This table is its dialog's MAIN line table — a line editor's batch grid,
   * a picker's list. Stamps `data-dialog-table` on the root, which the Dialog
   * reads in its full-screen state (a workbench dialog on a tablet) to run
   * the table to the sheet's edges with no frame and no radius, and to its
   * hairlines on the side(s) where the table ends the body
   * (Dialog.module.css › data-fullscreen, #246). A card or sheet framed by
   * the scrim ignores it. Leave it off a secondary table that shares the
   * dialog with a form (a repack history, a duplicates list): that one keeps
   * its frame. A table that is the body's only child gets the same treatment
   * without it; saying so still records the intent.
   *
   * If the table sits inside the editor's OWN scroll box, spread
   * `DIALOG_SCROLL` (from Dialog) on that box too, or the table's first and
   * last columns are clipped instead of reaching the sheet's edge. All three
   * hooks and the chain rule: `DialogProps.size`.
   */
  dialogTable?: boolean;

  /**
   * Row grouping (ui-standards § tables › row groups): offers a toolbar toggle
   * that gathers the rows sharing `columnId`'s value under one group row —
   * expandable to its rows, its line count beside the value, and a figure in
   * every column that names an `aggregationFn` (a column without one stays
   * blank on the group row). A group of one row shows as that row.
   *
   * Table view only, and only on a table where a page never splits a group:
   * a group is built from the rows on screen, so a group cut across pages
   * would total part of itself. Either every row arrives together, or the
   * server pages by group (a `<entity>Groups` query, e.g. the stock list's
   * `stockLineGroups`) — that page reads `isRowGrouped` to know when to ask
   * for groups, and can sort the groups by a total the server worked out.
   * The toggle persists as `groupRows` config (needs `setConfig`); expansion
   * is the table's own, and starts collapsed. `label` names the toggle
   * ("Group by item").
   *
   * Grouping leaves the column ORDER alone (groupedColumnMode: false) — the
   * group row's label leads the first visible column wherever `columnId` sits,
   * so there is no reason to shuffle a user's columns when they toggle it.
   */
  rowGroup?: { columnId: string; label: () => string };

  // --- Pagination (optional), STATE owned by the page. --- When set, the
  // table's footer bar shows the Pagination control (its default face — the
  // selection action bar replaces it while rows are selected, see
  // `selectionActions`). The page still owns offset/pageSize/total (URL-backed,
  // kdd/url-structure) and this table is pure presentation over them — it does
  // not page rows itself (manual, server-driven; see kdd/table-state). Omit for
  // a non-paginated table.
  pagination?: PaginationProps;
  /**
   * The page shown, for a host that pages this table but renders the pager
   * itself — a detail view's line table, whose pager sits in the status
   * footer (ui-standards § tables → pagination). The table only reads it to
   * scroll back to the first row when the page changes; it draws no pager
   * and no row count. Ignored when `pagination` is set.
   */
  page?: Pick<PaginationProps, 'offset' | 'pageSize'>;
};

export function DataTable<T, K extends string, G extends string = never>(
  props: DataTableProps<T, K, G>
): JSX.Element {
  // Full screen is a shell-level mode (menu bar, app footer and page header
  // all hide, so the table + its footer fill the viewport — see AppShell/Page).
  // The button just flips the shared shell flag. Outside a shell (e.g. the
  // component showcase) there's no provider, so fall back to a local signal —
  // the button still toggles, table-scoped.
  const shellFullScreen = useFullScreen();
  const [localFullScreen, setLocalFullScreen] = createSignal(false);
  const fullScreen = () => shellFullScreen?.isFullScreen() ?? localFullScreen();
  const setFullScreen = (value: boolean) =>
    shellFullScreen
      ? shellFullScreen.setFullScreen(value)
      : setLocalFullScreen(value);

  // The page's filter bar, resolved ONCE. `filters` is a JSX prop, i.e. a lazy
  // getter that re-instantiates its subtree on every read — and the toolbar
  // reads it twice (once to test for presence, once to render), so without this
  // a whole FilterBar is built and thrown away on every read, taking its
  // signals, focus targets and debounce timers with it
  // (kdd/solid-reactivity-pitfalls §3).
  const filters = children(() => props.filters);
  // Resolved once for the same reason: it is read to test and to render.
  const emptyPage = children(() => props.emptyPage);

  // --- Sort (manual: the page provides ordered rows and owns the sort state)
  // --- Controlled: the SortingState mirrors the page's props.sort, and a
  // header click notifies the page via onSort. The page speaks sortKey (the
  // GraphQL field) while TanStack keys SortingState by the resolved column id —
  // sortKeyToId / sortIdToKey map between them (see tableHelpers.ts).
  //
  // functionalUpdate is TanStack's own helper: onSortingChange is called with
  // an updater that may be a value OR a fn(old => next), so we apply it against
  // the current sorting() to read the concrete next state. TanStack has already
  // computed the next direction, so we pass its desc straight through rather
  // than re-deriving the asc/desc cycle.
  //
  // Memoized: every state field handed to createSolidTable is read via a
  // `get` in its config, and TanStack recomputes internal state off a
  // field's IDENTITY, not deep equality. A plain function here would build a
  // fresh array/object on EVERY read regardless of whether the underlying
  // props changed, which can sustain a self-triggering re-render loop with no
  // real dependency change behind it (this shape of bug caused a genuine
  // slow-load regression in the stocktake detail view — see the `columns`
  // memo below, the same fix applied to every state getter in this file).
  const sorting = createMemo<SortingState>(() =>
    props.sort
      ? [
          {
            id: sortKeyToId(props.columns, props.sort.key),
            desc: props.sort.desc,
          },
        ]
      : []
  );
  const onSortingChange = (updater: Updater<SortingState>) => {
    const sort = functionalUpdate(updater, sorting())[0];
    if (!sort) return;
    const key = sortIdToKey(props.columns, sort.id);
    if (key) props.onSort?.(key, sort.desc);
  };

  // --- Selection ⇄ the page's selectedIds (controlled, like sort/config) ---
  // rowSelection is derived from props.selectedIds; a change is resolved
  // against it and reported back.
  const rowSelection = createMemo<RowSelectionState>(() =>
    Object.fromEntries((props.selectedIds ?? []).map(id => [id, true]))
  );
  const onRowSelectionChange = (u: Updater<RowSelectionState>) => {
    const next = functionalUpdate(u, rowSelection());
    const ids = Object.keys(next).filter(id => next[id]);
    props.onSelectionChange?.(ids);
  };

  // The footer's selection face shows while rows are selected AND the page has
  // supplied its bulk actions — a page still rendering its own selection footer
  // (not yet migrated to `selectionActions`) keeps the pager face, so the two
  // footers never double up.
  const selectedCount = () => props.selectedIds?.length ?? 0;
  const selectionBarActive = () =>
    props.selectionActions !== undefined && selectedCount() > 0;

  // Is there a pager to show? Always, when `pagination` is passed — except in a
  // `conditional` pager's zero-row state, where the bar is dropped whole (see
  // the footer below, and Pagination's `paginationState`).
  const paginationVisible = () =>
    props.pagination !== undefined &&
    paginationState(props.pagination) !== 'hidden';

  // --- Column config ⇄ the page's resolved config
  // (order/sizing/pinning/visibility) --- Each field mirrors props.config into
  // TanStack state, with TanStack's own empty default (an absent field means
  // "TanStack decides" — declaration order, all visible, etc.). Each on*Change
  // resolves TanStack's updater against the current value (same as
  // sort/selection above) and hands the concrete value to setConfig — so the
  // page receives a value, not an updater. Inlined per field (no generic
  // helper) — four small, click-through handlers.
  //
  // Each keeps its previous value while the contents are unchanged (#1890).
  // The resolved config is a NEW object on every write, so without that a
  // width saved at the end of a resize drag handed TanStack a fresh `[]`
  // column order — and TanStack's memos compare by reference, so it rebuilt
  // every cell object and the table remounted every body cell (517 on the
  // items list) just to save one width.
  const columnOrder = createMemo(
    (): ColumnOrderState => props.config?.columnOrder ?? [],
    undefined,
    { equals: shallowEqual }
  );
  const columnPinning = createMemo(
    (): ColumnPinningState => props.config?.columnPinning ?? {},
    undefined,
    { equals: samePinning }
  );
  const columnVisibility = createMemo(
    (): VisibilityState => props.config?.columnVisibility ?? {},
    undefined,
    { equals: sameRecord }
  );

  // View mode is a config field but NOT a TanStack state (no on*Change) — read
  // it directly. Below the compact breakpoint the table is ALWAYS card (the
  // toggle is suppressed there); above it, the persisted `viewMode` wins,
  // defaulting to 'table'. A page opts a table into card-by-default by seeding
  // its base-band `viewMode: 'card'` config.
  const isCompact = useIsCompact();
  const viewMode = (): ViewMode =>
    isCompact() ? 'card' : (props.config?.viewMode ?? 'table');

  // --- Row grouping (rowGroup) --- On only in table view, and only when the
  // page offers it AND the persisted toggle says so. Cards never group: a card
  // is one record. Expansion is ephemeral table state, like row focus. The
  // test is isRowGrouped, which a server-grouped page shares to pick its query.
  const grouped = () =>
    props.rowGroup !== undefined && isRowGrouped(props.config, isCompact());
  // Same reference-keeping as columnOrder above: a fresh `[]` here also makes
  // TanStack rebuild every cell.
  const grouping = createMemo(
    (): GroupingState => (grouped() ? [props.rowGroup!.columnId] : []),
    undefined,
    { equals: shallowEqual }
  );
  const [expanded, setExpanded] = createSignal<ExpandedState>({});

  // --- Sort control (card view). With no clickable column headers, sorting
  // moves to a toolbar popover. Its options are the sortable columns (those
  // declaring a sortKey); picking one sorts ascending, re-picking the active
  // one flips direction — the SAME onSort a header click calls, so the page's
  // sort state model is untouched. Shown only in card view (headers handle it
  // in table view) and only when the page wired onSort + has sortable columns.
  const sortableColumns = () =>
    props.columns.filter(c => c.sortKey !== undefined);
  // A column's header text, for a sort-option label. Our `header` is always a
  // FUNCTION (columnTypes.ts narrows it that way so the text re-resolves on a
  // locale change), so it must be CALLED — the old `typeof header === 'string'`
  // test never matched and every option fell back to the raw sortKey
  // ("itemCode", "costPricePerPack"). Same treatment as HeaderCell
  // (renderTemplate), CardView.columnHeaderText and ColumnSettings.label; none
  // of our headers read the context argument, so an empty one is safe. The
  // sortKey stays the last resort for a column with no header at all.
  const columnLabel = (c: Column<T, K, G>): JSX.Element => {
    // A column whose grid header renders iconic or empty names itself with
    // meta.textLabel (the comment column's glyph, the line editor's
    // auto-allocation tick). A sort option has to read as a word, so it wins
    // over the header here exactly as it does in the Columns popover and a
    // card's field caption. Latent while no such column is sortable; wired up
    // so the next one that is doesn't put a glyph in the Sort menu.
    const textLabel = c.meta?.textLabel;
    if (textLabel) return textLabel();
    return typeof c.header === 'function'
      ? c.header({} as HeaderContext<T, unknown>)
      : (c.header ?? c.sortKey ?? '');
  };
  const activeSortColumn = (): Column<T, K, G> | undefined =>
    props.sort
      ? sortableColumns().find(c => c.sortKey === props.sort!.key)
      : undefined;
  const chooseSort = (key: K) => {
    if (props.sort?.key === key) props.onSort?.(key, !props.sort.desc);
    else props.onSort?.(key, false);
  };
  const showSortControl = () =>
    viewMode() === 'card' &&
    props.onSort !== undefined &&
    sortableColumns().length > 0;

  // Row density (ui-standards § tables → row heights) — a view-level config
  // field like viewMode, chosen in the Settings popover and stamped as
  // data-density on the <table> (row heights + cell padding mapped in CSS).
  // Comfortable is the spec's ⭐ default on desktop; below the nav-overlay
  // width the DEFAULT grows to spacious (ui-standards § tables → responsive;
  // Carl 2026-07-24: keyed to the existing breakpoint, not the spec's 1280
  // band). An explicit user choice (config) wins at any width; Reset clears
  // it and the responsive default resumes.
  const isNarrow = useIsNavOverlay();
  const viewDensity = () =>
    props.config?.viewDensity ?? (isNarrow() ? 'spacious' : 'comfortable');

  // Reset the table to its default layout (the Settings popover's ONE reset —
  // ui-standards § tables → column management): clear every user-layer
  // override for the current band by writing `undefined` through setConfig, so
  // resolution falls through to the global/default layers (and appData prunes
  // the emptied user entry). NOT TanStack's reset* — those write TanStack's
  // own empty initialState INTO the user layer, which would shadow the page's
  // default layer (e.g. its start-hidden columns) instead of revealing it.
  const resetConfig = () => {
    for (const key of CONFIG_KEYS) props.setConfig?.(key, undefined);
  };

  // Column sizing crosses a unit boundary: config/appData stores REM (so
  // widths scale with the root font-size like the rest of the UI — see
  // utils/rem), but TanStack works in PX. So the state getter converts the
  // stored rem → px, and commits convert px → rem.
  //
  // Live resize (columnResizeMode 'onChange') would otherwise persist on every
  // drag tick. Instead a TRANSIENT px signal overlays config DURING an active
  // drag: onColumnSizingChange writes it (keeps the column moving live, no
  // persistence), and an effect commits px→rem via setConfig once the drag
  // ends, then clears it. Non-drag changes (the size input in ColumnSettings)
  // come through setConfig directly and persist immediately.
  const [transientSizing, setTransientSizing] =
    createSignal<ColumnSizingState | null>(null);
  // The dragged column's width when its drag started (px), so a press that
  // never moves commits nothing (the drag-end effect below).
  let resizeStart: ResizeStart | undefined;
  const configSizingPx = createMemo(
    (): ColumnSizingState => {
      const rem = props.config?.columnSizing ?? {};
      return Object.fromEntries(
        Object.entries(rem).map(([id, r]) => [id, remToPx(r)])
      );
    },
    undefined,
    { equals: sameRecord }
  );
  const pxToRemSizing = (px: ColumnSizingState): ColumnSizingState =>
    Object.fromEntries(Object.entries(px).map(([id, p]) => [id, pxToRem(p)]));
  // A table with no `setConfig` (a dialog's review table) has nowhere to
  // persist a resize, so it keeps the widths itself for as long as it's on
  // screen. Without this a dragged column snapped back on release (#2768).
  const [localSizingPx, setLocalSizingPx] = createSignal<ColumnSizingState>();
  const commitSizing = (px: ColumnSizingState) => {
    if (props.setConfig) props.setConfig('columnSizing', pxToRemSizing(px));
    else setLocalSizingPx(px);
  };
  const columnSizing = (): ColumnSizingState =>
    transientSizing() ?? localSizingPx() ?? configSizingPx();

  // Table view shows a column unless it's declared card-only
  // (meta.hideOnTable). TanStack keeps the FULL column set (config/order/sizing
  // stay whole); we just skip rendering a card-only column's header/body/footer
  // cells here, and the Columns popover drops card-only columns in table view
  // (see ColumnSettings). A card-only column with a footer must not force a
  // <tfoot>, so hasFooter gates on this too. (Card grouping is card-view only —
  // see props.cardGroups / CardView — so table view no longer filters by
  // group.)
  const showInTableView = (columnDef: {
    meta?: { hideOnTable?: boolean };
  }): boolean => !columnDef.meta?.hideOnTable;

  // Does any table-view column declare a `footer`? Drives whether the footer
  // band renders at all — a table with no summed columns has no <tfoot>.
  const hasFooter = (): boolean =>
    props.columns.some(col => col.footer !== undefined && showInTableView(col));
  // Memoized: TanStack treats a new `columns` identity as a config change and
  // updates its internal state accordingly, which (via the getter below) can
  // re-trigger whatever reactive scope reads `props.columns` — a loop with no
  // real change behind it if `.map()` reran on every read regardless of
  // whether `props.columns` itself changed. Memoizing on `props.columns`
  // breaks that: the mapped array is only rebuilt when the caller's columns
  // actually change.
  const columnDefs = createMemo(() => props.columns.map(toColumnDef));

  // The visibility TanStack is run on — the persisted map with every STRUCTURAL
  // column forced visible (resolveColumnVisibility explains why the flag alone
  // isn't enough). Resolved here rather than per page so it's one rule for
  // every caller, and the change handler below resolves TanStack's updater
  // against THIS map, so the next visibility write heals a stale entry.
  const resolvedColumnVisibility = createMemo(
    (): VisibilityState =>
      resolveColumnVisibility(columnVisibility(), columnDefs()),
    undefined,
    { equals: sameRecord }
  );

  const table = createSolidTable<T>({
    get data() {
      return props.rows;
    },
    get columns() {
      return columnDefs();
    },
    state: {
      get sorting() {
        return sorting();
      },
      get rowSelection() {
        return rowSelection();
      },
      get columnOrder() {
        return columnOrder();
      },
      get columnSizing() {
        return columnSizing();
      },
      get columnPinning() {
        return columnPinning();
      },
      get columnVisibility() {
        return resolvedColumnVisibility();
      },
      get grouping() {
        return grouping();
      },
      get expanded() {
        return expanded();
      },
    },
    ...SORTING_OPTIONS,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    // A group row is never selected itself — ticking it selects its rows
    // (TableRow), so only real row ids ever reach the page's selectedIds.
    get enableRowSelection() {
      return props.enableSelection
        ? (row: TanRow<T>) => !row.getIsGrouped()
        : false;
    },
    onSortingChange,
    onExpandedChange: u => setExpanded(functionalUpdate(u, expanded())),
    // Expansion survives a refetch (a saved line must not fold its group).
    autoResetExpanded: false,
    onRowSelectionChange,
    onColumnOrderChange: u =>
      props.setConfig?.('columnOrder', functionalUpdate(u, columnOrder())),
    // Sizing (px): during a live resize drag, park it in the transient signal
    // (moves the column, no persistence); the effect below commits px→rem on
    // drag end. Any other sizing change (the ColumnSettings size input)
    // persists immediately as rem.
    onColumnSizingChange: u => {
      const nextPx = functionalUpdate(u, columnSizing());
      if (table.getState().columnSizingInfo.isResizingColumn) {
        setTransientSizing(nextPx);
      } else {
        commitSizing(nextPx);
      }
    },
    onColumnPinningChange: u =>
      props.setConfig?.('columnPinning', functionalUpdate(u, columnPinning())),
    onColumnVisibilityChange: u =>
      props.setConfig?.(
        'columnVisibility',
        functionalUpdate(u, resolvedColumnVisibility())
      ),
    getRowId: row => props.rowKey(row),
    getCoreRowModel: getCoreRowModel(),
    getGroupedRowModel: getGroupedRowModel(),
    // Keep the user's column order when grouping is on. TanStack's default
    // ('reorder') moves the grouped column to the front while grouped, so a
    // user who had reordered their columns would see one jump on every toggle.
    // The group row's label leads the first visible column regardless (see
    // TableRow's labelColumnId / rowGroup's groupLabelColumnId), so nothing is
    // gained by the shuffle.
    groupedColumnMode: false,
  });

  // The rows table view draws, in order. Ungrouped that is TanStack's row
  // model as-is; grouped, see displayedRows (a group of one row is drawn as
  // that row). Not TanStack's expanded row model, which would also unfold a
  // single-row group under "expand all".
  const displayRows = createMemo((): TanRow<T>[] =>
    displayedRows(table.getRowModel().rows)
  );
  // The groups the expander can open — the ones with more than one row.
  const expandableGroups = () =>
    table
      .getRowModel()
      .rows.filter(row => row.getIsGrouped() && row.subRows.length > 1);
  const allGroupsExpanded = () => {
    const groups = expandableGroups();
    return groups.length > 0 && groups.every(row => row.getIsExpanded());
  };
  const toggleAllGroups = () => setExpanded(allGroupsExpanded() ? {} : true);

  // Commit a live resize once the drag ends: when isResizingColumn clears and
  // we hold a transient px sizing, convert it to rem, persist via setConfig,
  // and drop the transient (config, now updated, takes over as the source).
  // Guarded by `on` so it only fires on the resizing-state transition, not on
  // unrelated reactivity.
  const isResizing = () => table.getState().columnSizingInfo.isResizingColumn;
  // Whether ANY column is being dragged — true from press to release. A memo,
  // because the drag state behind it changes on every pointer move.
  const resizeActive = createMemo(() => Boolean(isResizing()));
  createEffect(
    on(isResizing, (resizing, wasResizing) => {
      if (wasResizing && !resizing) {
        const pending = transientSizing();
        if (pending && resizeMoved(resizeStart, pending)) commitSizing(pending);
        setTransientSizing(null);
        resizeStart = undefined;
      }
    })
  );

  // While a column is being dragged, body rows out of view paint nothing
  // (#1890). The browser repaints every row on each tick of a drag, scrolled
  // out of view or not (its paint area runs thousands of pixels past the
  // scroll box), which made each tick slower and, worse, uneven. A row parked
  // with `visibility: hidden` (data-paint-off) still takes part in layout, so
  // the column widths come out exactly as before; it just isn't drawn. An
  // IntersectionObserver keeps the set right as rows move during the drag: a
  // scroll, or a wrapping column whose rows grow or shrink, brings rows in and
  // out of view, and the margin reveals a row before it arrives. The row
  // holding focus is never hidden (that would blur its field). Everything
  // comes back on release.
  createEffect(
    on(resizeActive, active => {
      const body = scrollBox?.querySelector('table')?.tBodies[0];
      if (!active || !scrollBox || !body) return;
      const parked = new Set<HTMLElement>();
      const observer = new IntersectionObserver(
        entries => {
          for (const { target, isIntersecting } of entries) {
            const row = target as HTMLElement;
            if (isIntersecting || row.contains(document.activeElement)) {
              delete row.dataset.paintOff;
              parked.delete(row);
            } else {
              row.dataset.paintOff = '';
              parked.add(row);
            }
          }
        },
        { root: scrollBox, rootMargin: '200px 0px' }
      );
      for (const row of body.rows) observer.observe(row);
      onCleanup(() => {
        observer.disconnect();
        for (const row of parked) delete row.dataset.paintOff;
      });
    })
  );

  // Start a drag from the width the user SEES (#1890). TanStack starts a drag
  // from getSize(), but a column on its default size has that size only as a
  // min-width floor, and its content or the table's spare space usually draws
  // it wider (by 54px on the items list's Code column). From the floor, the
  // edge would sit still until the pointer covered that gap, and a drag
  // narrower than the drawn width would do nothing. HeaderCell calls this just
  // before TanStack's handler, which reads the new size as the drag's start.
  // Parked in the transient sizing, not config, so it only persists if the
  // drag goes on to move. The recorded start is that same width, so a press
  // that never moves saves nothing, a capped column drawn past its cap
  // included (the rules: columnResize.ts).
  const startColumnResize = (column: TanColumn<T>, renderedPx: number) => {
    const size = column.getSize();
    resizeStart = dragStart(column.id, renderedPx, size);
    if (resizeStart.px !== size) {
      setTransientSizing({ ...columnSizing(), [column.id]: resizeStart.px });
    }
  };

  // A column's width for its header cell — one memo per column (#1890). A cell
  // reading column.getSize() itself would depend on the WHOLE sizing state, so
  // each tick of a resize drag would re-run the render effect of every cell —
  // and that effect recomputes all of the cell's attributes, pinned-column
  // lookups included, only to write the same values back. A memo stops at an
  // unchanged value, so a tick reaches the dragged column's header alone
  // (body cells carry no width at all — see TableRow). Keyed by id and
  // resolved through the table on each run, so a column rebuilt from a new
  // `columns` prop still reads its own def. Created under the table's owner,
  // so they're disposed with it.
  //
  // A width the user set is exact (HeaderCell) — except on the column that
  // fills the row once every column has one (the rule: columnResize.ts). Drawn
  // order is the DOM's: left-pinned, unpinned, right-pinned.
  const fillColumn = createMemo(() =>
    fillColumnId(
      [
        ...table.getLeftVisibleLeafColumns(),
        ...table.getCenterVisibleLeafColumns(),
        ...table.getRightVisibleLeafColumns(),
      ]
        .filter(c => showInTableView(c.columnDef))
        .map(c => c.id),
      columnSizing()
    )
  );
  const owner = getOwner();
  const widthMemos = new Map<string, () => ColumnWidth>();
  const columnWidth = (column: TanColumn<T>): ColumnWidth => {
    let width = widthMemos.get(column.id);
    if (!width) {
      const id = column.id;
      width = runWithOwner(owner, () => {
        const memo = createMemo(
          (): ColumnWidth => ({
            px: (
              table.getAllLeafColumns().find(c => c.id === id) ?? column
            ).getSize(),
            exact: columnSizing()[id] !== undefined && fillColumn() !== id,
          }),
          undefined,
          { equals: (a, b) => a.px === b.px && a.exact === b.exact }
        );
        return memo;
      })!;
      widthMemos.set(id, width);
    }
    return width();
  };

  // --- Keyboard row navigation (KB-N1/KB-E5, issue #1006) ---
  // Table-owned, unlike sort/selection which the page owns — row focus is
  // ephemeral keyboard position, not URL state (kdd/table-state). `Enter` opens
  // the focused row through the SAME onRowClick a mouse uses, so the two paths
  // cannot diverge (KB-E5). See createRowFocus.ts for why the TABLE is the tab
  // stop and the rows are not.
  let tableEl: HTMLTableElement | undefined;
  const rowNavigation = () =>
    props.rowNavigation ?? props.onRowClick !== undefined;
  const rowKeys = createMemo(() => displayRows().map(row => row.id));

  // Grouped rows (meta.groupRows; ui-standards § tables › grouped rows): each
  // grouped column's runs of equal values over the rows AS RENDERED — sorted,
  // paged — keyed by row and column. Recomputed when the rows change; read
  // only by grouped columns' cells. A table with no grouped column reads no
  // rows here and always answers the same empty map, so nothing downstream
  // re-runs.
  const groupedColumns = createMemo(() =>
    table.getAllLeafColumns().filter(column => column.columnDef.meta?.groupRows)
  );
  const groupRuns = createMemo((): ReadonlyMap<string, GroupPosition> => {
    const columns = groupedColumns();
    if (columns.length === 0) return NO_GROUP_RUNS;
    const rows = table.getRowModel().rows;
    const runs = new Map<string, GroupPosition>();
    for (const column of columns)
      groupPositions(rows.map(row => row.getValue(column.id))).forEach(
        (position, i) => runs.set(`${rows[i].id}\u0000${column.id}`, position)
      );
    return runs;
  });
  const groupPosition = (cell: Cell<T, unknown>): GroupPosition | undefined =>
    groupRuns().get(`${cell.row.id}\u0000${cell.column.id}`);
  const rowFocus = createRowFocus({
    onOpenRow: key => {
      const row = displayRows().find(candidate => candidate.id === key);
      // Enter on a group row does what a click does: folds or unfolds it.
      if (row?.getIsGrouped()) row.toggleExpanded();
      else if (row && (props.rowClickable?.(row.original) ?? true))
        props.onRowClick?.(row.original);
    },
  });

  // A highlight that outlives its row is dropped (a filter, a page change, a
  // delete, a reordering refetch). `on` so it fires on the row set changing and
  // not on the focus signal keepInRange itself writes.
  createEffect(
    on(rowKeys, keys => {
      if (rowNavigation()) rowFocus.keepInRange(keys, tableEl);
    })
  );

  /*
   * KB-F1: "A list screen seeds its table, making arrow-key row navigation
   * available immediately… It MUST NOT steal focus from a text field that
   * already holds it — an arrival that races a search field or a just-dismissed
   * palette yields to the field" (OMS-REG-KBD-02.17/.18).
   *
   * Done HERE rather than by each page handing in a focus target (the shape
   * that was removed with the first build): the seed is the same on all ~30
   * list screens, and one that every page must remember is one that a new page
   * silently lacks — which is the state issue #1006 reports.
   *
   * Four things it yields to, each a case where the keyboard is already
   * claimed: a text field mid-word (the spec's own carve-out, which covers the
   * command palette's search since the palette is still up while the route
   * commits), anything inside a table (a second table on the same screen, or
   * this table's own filter bar), a tab reached by the keyboard (the user
   * arrowing through a tab strip mounts each tab's table as they pass it, and
   * the tabs pattern keeps focus on the tab; a tab clicked with the mouse
   * still hands the keyboard to its table), and a table inside a dialog —
   * there the dialog's `initialFocus` decides where the keyboard lands, and
   * the surface context is how a component knows it is in one.
   */
  const inDialogSurface = useSurfaceActive() !== undefined;
  let seeded = false;
  /*
   * The seed is a starting position, not a focus the user asked for, so it must
   * not draw the table's focus ring — `:focus-visible` alone cannot tell the
   * two apart (it reports "keyboard" for a programmatic focus whenever the last
   * input was a key, which is exactly how a user arrives at the next list).
   * This flag says "this focus is the seed"; the ring is suppressed while it is
   * set (DataTable.module.css) and it is dropped below on the first key or the
   * first focus change, so a later Tab onto the table shows the ring normally.
   */
  const [focusSeeded, setFocusSeeded] = createSignal(false);
  const seedKeyboard = () => {
    const active = document.activeElement;
    if (isTextEntry(active)) return;
    if (active?.closest('[data-datatable]')) return;
    if (
      active?.getAttribute('role') === 'tab' &&
      active.matches(':focus-visible')
    )
      return;
    setFocusSeeded(true);
    tableEl?.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (seeded || inDialogSurface || !rowNavigation()) return;
    if (rowKeys().length === 0) return;
    seeded = true;
    seedKeyboard();
  });

  // --- Column pinning: freeze a pinned column against the left/right edge on
  // horizontal scroll --- TanStack tracks WHICH columns are pinned
  // (columnPinning state, set via ColumnSettings); it's on us to make them
  // sticky. For a cell we compute position:sticky + the inline-start/end offset
  // = the summed widths of the pinned columns before (left) / after (right) it,
  // plus the leading fixed selection column for left offsets.
  // Returns undefined for an unpinned cell.
  //
  // The leading selection column is a FIXED box (see .selectCell — hard min/max
  // so content can't widen it) and is itself pinned-left (it must not scroll
  // away either). This px MUST equal that box width, or the first data column
  // scrolls through a seam beside it. The width's ONE source is
  // --table-leading-col (3rem, on the table .root — see DataTable.module.css);
  // we mirror the same rem here via remToPx (reads the live root font-size, so
  // it tracks the compact-band 85% root too). leadingWidth is its total.
  const leadingColPx = () => remToPx(3); // keep 3 in sync with --table-leading-col
  // The leading fixed columns: the group expander (while grouped), then the
  // selection column.
  const leadingCount = () =>
    (grouped() ? 1 : 0) + (props.enableSelection ? 1 : 0);
  const leadingWidth = () => leadingCount() * leadingColPx();

  // The sticky style for a data column's cell (header or body), or undefined
  // when unpinned. Only position + edge offset — z-index (the header-over-body
  // / pinned-over-scrolling stacking) is owned entirely by CSS
  // (.td[data-pinned] vs .th[data-pinned]), so the SAME style is safe on a
  // header or a body cell without an inline z-index overriding the CSS layer.
  //
  // The rendered sticky offset of each pinned column, keyed by column id: how
  // far its frozen edge sits from the box's inline-start (left-pinned) or
  // inline-end (right-pinned). Measured off the header row — see pinnedStyle
  // for why TanStack's own numbers can't be used.
  const [pinnedOffsets, setPinnedOffsets] = createSignal<
    Record<string, number>
  >({});
  // How wide the frozen blocks are at each physical edge, measured in the same
  // walk. The UNPINNED cells take them as scroll margin (--frozen-left/right,
  // see DataTable.module.css), so a control scrolled or focused into view — a
  // Tab into the next cell, a save jumping to a field — stops clear of the
  // pinned columns rather than under them: the browser's own scroll-into-view
  // knows nothing of sticky cells. Not scroll PADDING on the box: that also
  // counts the pinned cells' own controls as hidden, so a Tab onto a row's
  // select box scrolled the table back toward its start.
  // A caller that wants a whole cell in view, header and all, scrolls the cell
  // rather than its control (scrollCellIntoView).
  const [frozenWidths, setFrozenWidths] = createSignal({ left: 0, right: 0 });
  let scrollBox: HTMLDivElement | undefined;
  let rootEl: HTMLDivElement | undefined;

  // Changing page (or rows per page) goes back to the first row: the pager
  // sits at the table's foot, so without this the new page opens scrolled to
  // its bottom. Keyed on the page shown, not on the pager's clicks, so it
  // also follows a pager the host renders elsewhere (`page`), the browser's
  // back/forward, and a filter that resets the offset. The memo holds a
  // string so a page that did not move (a refetch with a new total, the page
  // jump given the current page) changes nothing.
  const shownPage = createMemo(() => {
    const page = props.pagination ?? props.page;
    return page ? `${page.offset}:${page.pageSize}` : undefined;
  });
  // Not `defer`: a deferred `on` does not record the value it skipped, so
  // its first real change would arrive with no `before` and be dropped. The
  // first run (mount) has none either, which is what skips it.
  createEffect(
    on(shownPage, (now, before) => {
      if (now !== undefined && before !== undefined)
        scrollTableToTop(rootEl, scrollBox);
    })
  );

  // Walk the header row from each end, accumulating RENDERED widths for as long
  // as the cells are pinned to that side (a frozen block is always a prefix or
  // suffix of the row). The leading select cell is the first cell measured, so
  // left offsets include it without a special case.
  const measurePinnedOffsets = () => {
    const headerRow = scrollBox?.querySelector('thead tr');
    if (!headerRow) return; // card view / pre-mount: keep the last measurement
    const cells = [...headerRow.children] as HTMLElement[];
    const next: Record<string, number> = {};

    let fromStart = 0;
    for (const cell of cells) {
      if (cell.dataset.pinned !== 'left') break;
      if (cell.dataset.columnId) next[cell.dataset.columnId] = fromStart;
      fromStart += cell.getBoundingClientRect().width;
    }

    let fromEnd = 0;
    for (const cell of [...cells].reverse()) {
      if (cell.dataset.pinned !== 'right') break;
      if (cell.dataset.columnId) next[cell.dataset.columnId] = fromEnd;
      fromEnd += cell.getBoundingClientRect().width;
    }

    // Only publish real changes: re-rendering identical offsets would churn
    // every pinned cell's style on each resize tick.
    setPinnedOffsets(current => {
      const keys = Object.keys(next);
      const same =
        keys.length === Object.keys(current).length &&
        keys.every(id => current[id] === next[id]);
      return same ? current : next;
    });
    // Each walk ends on its frozen block's full width.
    setFrozenWidths(current =>
      current.left === fromStart && current.right === fromEnd
        ? current
        : { left: fromStart, right: fromEnd }
    );
  };

  // A header label clamps to two lines (.thText), and a label that needs more
  // loses its tail. Chromium does NOT paint the line-clamp ellipsis under
  // `text-align: end`, so on a right-aligned (numeric) column that loss is
  // SILENT — "Target stock (AMC)" renders as "Target stock" with no marker of
  // any kind. Start/centre headers ellipsise correctly, and neither
  // `text-overflow: ellipsis` nor `block-ellipsis: auto` overrides the
  // end-aligned case (all four measured 2026-08-11), so there is no CSS-only
  // fix: the truncated headers have to be found and stamped.
  //
  // data-clipped flips the label to start alignment, where the ellipsis DOES
  // paint (see DataTable.module.css), and `title` hands back the full label on
  // hover — the same native hover-reveal a clipped body cell gets
  // (revealIfClipped in TableRow.tsx). Screen readers were never affected: the
  // full label stays in the DOM either way, so this is purely a sighted-user
  // repair.
  //
  // Measured with the other layout facts because a resize drag, a hidden
  // column, or a density change is exactly what turns clipping on and off. The
  // work is bounded to ONE header row (not the body), and the attributes it
  // writes change no widths, so it can't feed the observer that calls it.
  const markClippedHeaders = () => {
    const headerRow = scrollBox?.querySelector('thead tr');
    if (!headerRow) return; // card view / pre-mount
    for (const cell of [...headerRow.children] as HTMLElement[]) {
      const label = cell.querySelector<HTMLElement>(`.${styles.thText}`);
      if (!label) continue; // the leading select cell carries no label
      // The clamp hides whole LINES, so an over-long label overflows
      // vertically.
      if (label.scrollHeight > label.clientHeight) {
        cell.dataset.clipped = 'true';
        cell.title = label.textContent ?? '';
      } else {
        delete cell.dataset.clipped;
        cell.removeAttribute('title');
      }
    }
  };

  // --- Auto-fit a column to its widest content (issue #651) ---
  // The Excel gesture: double-clicking a header's resize divider snaps that
  // column to the width its content actually needs (HeaderCell's second
  // mousedown). What it writes is exactly what a DRAG writes — the column's
  // `size`, which HeaderCell draws as the column's exact width once the user
  // has set it — so the fitted width persists, layers, and clears with "Reset
  // table to default" like any other user width.
  //
  // Measured, not computed: only the DOM knows what the cells rendered (a
  // formatted number, a localised date, a status chip, this locale's glyph
  // widths at this density). Scope is one column of the CURRENT page — the only
  // "widest content" available without fetching every row.
  //
  // It fits both ways. An exact width takes no share of the table's spare
  // room, so a column fitted narrower draws narrower and the room goes to the
  // columns still on their defaults. The one exception is the column that
  // fills the row once every drawn column has a width the user set
  // (fillColumnId, columnResize.ts): its fitted width stays a floor, and it
  // still takes whatever room is left.

  // A cell's own inline padding, added back to its content width: a column
  // sized to bare text would clip against its own padding.
  const inlinePadding = (cell: HTMLElement): number => {
    const style = getComputedStyle(cell);
    return (
      parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd)
    );
  };

  // What a column's body / footer cells WANT, px — one entry per cell.
  //
  // Each cell is measured by a Range over its contents: a single-line cell is
  // `nowrap` + `overflow: hidden`, so its text lays out at full width and only
  // PAINTS clipped — the range's rect is the untruncated width even while an
  // ellipsis is on screen, and unlike scrollWidth it needs no engine-specific
  // padding correction.
  //
  // But a cell whose content is a BLOCK — an `HStack` of colour dot + kind icon
  // + name (the inbound Supplier column), a line-clamp wrapper — has a box that
  // STRETCHES to fill the cell, so measuring it where it stands reports the
  // width the column already has. Adding the cell's padding to that made every
  // double-click grow the column by its own padding, a ratchet (measured on
  // that column: 300 → 314 → 323 → …). So every element child is forced to
  // `width: max-content` first, which collapses such a box to the width its
  // content truly needs — the same unclamp-then-measure trick the header uses
  // below. Inline content ignores `width` and is measured as it lays out, which
  // is already intrinsic for a nowrap cell.
  //
  // Consequence worth knowing: a WRAPPING column (meta.wrapLines) is fitted to
  // its text on ONE line — bounded by the cap — not to N wrapped lines.
  //
  // The whole column is unconstrained before anything is read, then restored in
  // one pass: two layout flushes for the column instead of two per cell, and
  // nothing yields in between, so no frame paints the unconstrained cells.
  const cellContentWidths = (cells: HTMLElement[]): number[] => {
    const forced = cells.flatMap(cell =>
      ([...cell.children] as HTMLElement[]).map(child => {
        const width = child.style.width;
        child.style.width = 'max-content';
        return { child, width };
      })
    );
    const widths = cells.map(cell => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return range.getBoundingClientRect().width + inlinePadding(cell);
    });
    for (const { child, width } of forced) child.style.width = width;
    return widths;
  };

  // What the HEADER wants — measured differently, because its label is a
  // two-line clamp (.thText) inside a flex row (.thLabel): laid out it is
  // always exactly as wide as the column allows, so a Range would just hand the
  // column's own width back. Unclamp it for ONE synchronous measurement (a
  // max-content row, label on a single line), then restore. Nothing yields
  // between the two writes, so no frame ever paints the unclamped header. The
  // reserved sort-indicator slot sits inside .thLabel, so its width comes
  // along.
  const headerContentWidth = (th: HTMLElement): number => {
    const label = th.querySelector<HTMLElement>(`.${styles.thLabel}`);
    if (!label) return 0; // the leading select cell carries no label
    const text = label.querySelector<HTMLElement>(`.${styles.thText}`);
    label.style.width = 'max-content';
    if (text) {
      text.style.display = 'block';
      text.style.whiteSpace = 'nowrap';
    }
    const wanted = label.getBoundingClientRect().width;
    label.style.width = '';
    if (text) {
      text.style.display = '';
      text.style.whiteSpace = '';
    }
    return wanted + inlinePadding(th);
  };

  const autoFitColumn = (column: TanColumn<T>) => {
    if (!scrollBox || !column.getCanResize()) return;
    // Cells are addressed by their PUBLISHED ids (e2e/TESTIDS.md —
    // `header-`/`cell-`/`footer-<columnId>`), escaped because a column id can
    // carry dots (`item.code`).
    const id = CSS.escape(column.id);
    const header = scrollBox.querySelector<HTMLElement>(
      `thead [data-column-id="${id}"]`
    );
    const cells = [
      ...scrollBox.querySelectorAll<HTMLElement>(
        `tbody [data-testid="cell-${id}"], tfoot [data-testid="footer-${id}"]`
      ),
    ];
    // The cap is READ off a rendered cell rather than recomputed: a cell's
    // resolved max-width already IS the column's cap in px — its own `maxSize`
    // when it declares one, else the table's --table-cell-max-grow default, and
    // `none` for a wrapping column (which needs no cap: its content wraps
    // instead of running on). Measuring it keeps that token defined once, in
    // CSS.
    const capSource = cells[0] ?? header;
    const cap = capSource
      ? parseFloat(getComputedStyle(capSource).maxWidth)
      : NaN;
    const width = autoFitWidth(
      [
        ...(header ? [headerContentWidth(header)] : []),
        ...cellContentWidths(cells),
      ],
      {
        current: column.getSize(),
        cap: Number.isFinite(cap) ? cap : undefined,
      }
    );
    // Commit through TanStack's own setter, so it lands in
    // onColumnSizingChange like every other sizing change (kdd/table-state —
    // the brains stay TanStack's). No drag is in flight on a double-click, so
    // that handler persists it as rem immediately instead of parking it in the
    // transient signal.
    table.setColumnSizing(current => ({ ...current, [column.id]: width }));
  };

  // The edge offset is MEASURED (pinnedOffsets, above), because the only widths
  // TanStack can offer — getStart('left') / getAfter('right') — sum the
  // CONFIGURED sizes, and under our auto table layout a column's `size` is only
  // a min-width FLOOR: columns flex past it to fill the table. Summing floors
  // puts a second pinned column short of where the first one actually ends, so
  // it slides over its neighbour as you scroll and only freezes once it reaches
  // the too-small offset (a 64px-configured column rendering 90px overlapped by
  // 26px). Only columns that flex are affected, which is why it looked
  // intermittent. Pre-existing; reported by Carl 2026-07-28.
  //
  // Those getters remain the FALLBACK for the first paint, before there's a
  // header row to measure — the effect below corrects it in the same frame.
  // Both index by column id (not object identity), so a cell-context column
  // resolves against the table's column list; the earlier indexOf(column)
  // matched by reference and missed, summing the column's own width so a single
  // right-pinned column floated one column-width off the edge. The left
  // fallback adds leadingWidth() for the (also-pinned) leading select column;
  // measured left offsets already include it, since the select cell is the
  // first cell measured.
  const pinnedStyle = (column: TanColumn<T>): JSX.CSSProperties | undefined => {
    const side = column.getIsPinned();
    if (!side) return undefined;
    const measured = pinnedOffsets()[column.id];
    if (side === 'left') {
      const left = measured ?? leadingWidth() + column.getStart('left');
      return { position: 'sticky', left: `${left}px` };
    }
    return {
      position: 'sticky',
      right: `${measured ?? column.getAfter('right')}px`,
    };
  };

  // The leading selection column is pinned-left too (offset 0) so it stays
  // frozen alongside any left-pinned data columns. z-index is CSS-owned (see
  // pinnedStyle).
  const leadingPinnedStyle = (index: number): JSX.CSSProperties => ({
    position: 'sticky',
    left: `${index * leadingColPx()}px`,
  });

  // Inside a shell, full-screen is handled by hiding shell/page chrome — the
  // table stays in normal flow so its footer (pagination/selection) stays
  // visible below it. Only the standalone fallback (no shell, e.g. showcase)
  // needs the table's own fixed overlay.
  const overlay = () => fullScreen() && !shellFullScreen;

  // Is content hidden past the scroll box's left / right edge? Stamped on the
  // box as data-hidden-left / data-hidden-right, which is what reveals each
  // frozen block's shadow: a frozen column only casts one while content is
  // actually passing UNDER it (#617 — the always-on version read as a hard
  // band; see DataTable.module.css). Deliberately not "the table overflows":
  // an unscrolled table has clear air beside its leading column even though it
  // overflows to the right.
  //
  // Both edges are PHYSICAL (the leading column pins physical-left in either
  // direction), which takes reconciling the two scrollLeft conventions —
  // hiddenEdges owns that arithmetic and is unit-tested in scrollEdges.test.ts.
  //
  // Setting the same boolean is a no-op in Solid, so a scroll costs two
  // comparisons and re-renders nothing until an edge state actually flips.
  const [hiddenLeft, setHiddenLeft] = createSignal(false);
  const [hiddenRight, setHiddenRight] = createSignal(false);

  const syncHiddenEdges = () => {
    if (!scrollBox) return;
    const { left, right } = hiddenEdges(scrollBox, isRtl());
    setHiddenLeft(left);
    setHiddenRight(right);
  };

  // A box that scrolls but holds nothing focusable (a read-only list) takes a
  // tab stop of its own, or a keyboard user could never scroll it (WCAG 2.1.1,
  // axe scrollable-region-focusable, #3221). A table with links or inputs
  // doesn't need one: tabbing to them scrolls the box.
  const [scrollTabStop, setScrollTabStop] = createSignal(false);
  const syncScrollTabStop = () => {
    if (!scrollBox) return;
    const overflows =
      scrollBox.scrollHeight > scrollBox.clientHeight ||
      scrollBox.scrollWidth > scrollBox.clientWidth;
    setScrollTabStop(
      overflows && !scrollBox.querySelector(FOCUSABLE_INSIDE_SCROLL_BOX)
    );
  };

  // Both the hidden edges and the pinned offsets are layout facts, so they're
  // re-read together whenever layout could have moved.
  const remeasure = () => {
    syncHiddenEdges();
    syncScrollTabStop();
    measurePinnedOffsets();
    markClippedHeaders();
  };

  // Scrolling isn't the only thing that moves these — hiding a column, dragging
  // a resize handle, changing density or page size, or resizing the window all
  // change widths with no scroll event. Observing the box AND the table covers
  // both (the box for viewport-driven changes, the table for content-driven
  // ones). Publishing only real changes (see measurePinnedOffsets) keeps this
  // from feeding itself: the styles it writes are offsets, which move nothing.
  onMount(() => {
    if (!scrollBox) return;
    const observer = new ResizeObserver(remeasure);
    observer.observe(scrollBox);
    const table = scrollBox.querySelector('table');
    if (table) observer.observe(table);
    remeasure();
    onCleanup(() => observer.disconnect());
  });

  // Column state can redistribute widths WITHOUT resizing the table (it's
  // width: 100% of the box), which the observer above would never see — so
  // re-measure on the state that reshuffles columns. A locale flip is in here
  // too: it swaps the scrollLeft convention with nothing scrolling or resizing.
  // Solid runs effects after the DOM is patched, and getBoundingClientRect
  // forces the pending layout, so this reads post-change widths.
  createEffect(() => {
    const state = table.getState();
    void state.columnPinning;
    void state.columnVisibility;
    void state.columnOrder;
    void state.columnSizing;
    void grouped();
    void viewMode();
    void viewDensity();
    void isRtl();
    remeasure();
  });

  // Which cells sit on a frozen BLOCK's outer edge — the boundary the scrolling
  // content actually passes: the LAST left-pinned column and the FIRST
  // right-pinned one. That edge carries the freeze cue (a 1px seam at rest, the
  // shadow once content is under it); columns inside the block carry neither,
  // or the block would read as several separate frozen strips.
  //
  // Read from the per-side lists, NOT from getVisibleLeafColumns(): the two are
  // ordered differently, and only the per-side ones match the DOM. Header
  // groups are built [...left, ...center, ...right] with each pinned block in
  // its columnPinning array order, while getVisibleLeafColumns() follows
  // columnOrder. Reordering two pinned columns rewrites columnOrder alone, so
  // the two disagree and the cue stayed on the column that WAS outermost (Carl
  // 2026-07-28). Filtered by showInTableView for the same reason we don't use
  // TanStack's getIsLastColumn('left'): a column that isn't rendered can't
  // carry the cue.
  const framedPinned = (side: 'left' | 'right') =>
    (side === 'left'
      ? table.getLeftVisibleLeafColumns()
      : table.getRightVisibleLeafColumns()
    ).filter(column => showInTableView(column.columnDef));
  // Outermost = furthest from the scrolling content: the LAST left-pinned
  // column, the FIRST right-pinned one.
  const lastLeftPinnedId = () => framedPinned('left').at(-1)?.id;
  const firstRightPinnedId = () => framedPinned('right')[0]?.id;

  const frozenEdge = (column: TanColumn<T>): 'left' | 'right' | undefined => {
    if (column.id === lastLeftPinnedId()) return 'left';
    if (column.id === firstRightPinnedId()) return 'right';
    return undefined;
  };

  // With no data column pinned left, the leading selection column IS the left
  // block, so the cue falls on it (the CSS withholds only its 1px seam — #617
  // wants no line beside the checkbox, shadow or not).
  const leadingIsFrozenEdge = () => lastLeftPinnedId() === undefined;

  // Per-facet applicability for the Settings popover's resets (issue #572):
  // each reset is enabled only when that facet actually differs from the
  // default, derived from the resolved config (reactive) so it needs no extra
  // per-page plumbing. "Show all columns" keys on any column being hidden, not
  // a user override, so it's offered whenever there's something to reveal.
  const columnOrderChanged = () => {
    const order = props.config?.columnOrder;
    if (!order || order.length === 0) return false;
    const def = columnDefs().map(d => d.id);
    return order.length !== def.length || order.some((id, i) => id !== def[i]);
  };
  // Reads the RESOLVED map, not the raw config: a stale `false` on a structural
  // column is inert (see resolvedColumnVisibility), so it must not light up a
  // "Show all columns" reset that has nothing left to reveal.
  const anyColumnHidden = () =>
    Object.values(resolvedColumnVisibility()).some(v => v === false);
  const anyColumnSized = () =>
    Object.keys(props.config?.columnSizing ?? {}).length > 0;
  const anyColumnPinned = () => {
    const pinning = props.config?.columnPinning;
    return (pinning?.left?.length ?? 0) + (pinning?.right?.length ?? 0) > 0;
  };

  // The toolbar's icon-control cluster — the inline loading spinner, the card
  // Sort control, the view toggle, Columns, Settings and full screen. A
  // FUNCTION, not a stored element: it renders either in the table's own
  // toolbar or (controlsMount) portalled into the host's chrome row, and a
  // shared element node can only live in one place. Exactly one call renders.
  // Whether the control cluster has anything to show: the card-view sort
  // control, or a control the host wired — Settings (and with it the view
  // toggle and Columns, which both need setConfig) or full screen. The inline
  // loading spinner is deliberately not counted: it comes and goes, and a row
  // that appeared only while a refetch ran would jump the table about.
  // Off by default inside a dialog (toolbarState.ts).
  const showFullScreen = () =>
    showsFullScreenToggle(props.showFullScreen, inDialogSurface);
  const hasControls = () =>
    showSortControl() || !!props.setConfig || showFullScreen();
  // The toolbar row and the refetch indicator's home are decided together in
  // toolbarState.ts (pure, and unit-tested — the two rules have to agree, and
  // reading them apart once put two indicators on screen). Without the row the
  // table loses the hairline it carried; the seam moves to the table area
  // instead (see .root[data-no-toolbar] in the CSS).
  const showsRowCount = () =>
    props.pagination?.total !== undefined && props.showRowCount !== false;
  const toolbarInputs = (): ToolbarInputs => ({
    hasFilters: !!filters(),
    // The toolbar carries the row count, when there's one to show.
    hasPagination: showsRowCount(),
    controlsLifted: !!props.controlsMount,
    hasControls: hasControls(),
  });
  const hasToolbar = () => showsToolbarRow(toolbarInputs());

  // Loading indicator — a small inline spinner shown while a fetch runs AND
  // rows are already showing (a refetch on filter/sort/page — keepPreviousData
  // keeps the rows put). Signals "updating" without blanking or remounting the
  // table (#160/#196). Initial load (no rows yet) uses the centred spinner
  // below instead, so the two never show together.
  //
  // Its home is the control cluster, just left of the icons — which renders
  // in the toolbar row, or portalled into a host's own chrome row
  // (controlsMount). A table with NEITHER would otherwise lose the indicator
  // entirely — a search-driven modal list refetching with no sign of it — so
  // there, and only there, it floats in the table area's corner instead
  // (floatingRefetch below). A table whose controls are lifted keeps the
  // cluster's copy: rendering both put two of them on screen, and two
  // `table-loading-inline` nodes against the id contract (PR #749 re-review).
  const refetching = () =>
    !!props.loading && table.getRowModel().rows.length > 0;
  const refetchSpinner = (): JSX.Element => (
    <Spinner sizeRem={1.1} data-testid="table-loading-inline" />
  );
  // The cluster renders nowhere, so the indicator floats instead.
  const floatingRefetch = () =>
    refetching() && refetchIndicatorHome(toolbarInputs()) === 'floating';

  // The empty page shows in place of the table (see `emptyPage`).
  const showsEmptyPage = () =>
    !!emptyPage() && !props.loading && table.getRowModel().rows.length === 0;

  const controls = (): JSX.Element => (
    <div
      class={styles.toolbarControls}
      // Kept for its room while the empty page shows, but neither seen nor
      // reachable: there is nothing for it to act on.
      data-placeholder={showsEmptyPage() ? '' : undefined}
    >
      <Show when={refetching()}>
        <span class={styles.toolbarLoading}>{refetchSpinner()}</span>
      </Show>
      {/* Sort control — card view only (no clickable headers there): a
            labelled popover showing the active sort field + direction, listing
            the sortable columns. Calls the same onSort as a header click. */}
      <Show when={showSortControl()}>
        <Popover
          placement="bottom-end"
          triggerClass={styles.sortTrigger}
          triggerTestId="table-sort"
          triggerLabel={t('table.sort')}
          closeOnClickInside
          class={styles.controlPopover}
          trigger={
            <>
              <span class={styles.sortTriggerLabel}>
                {activeSortColumn()
                  ? columnLabel(activeSortColumn()!)
                  : t('table.sort')}
              </span>
              {/* Same direction glyph as the table header's sort indicator
                    (↓ desc / ↑ asc, .sortIndicator), pushed to the pill's
                    trailing edge (justify-content) regardless of label width. */}
              <Show when={props.sort}>
                <span class={styles.sortIndicator} aria-hidden="true">
                  {props.sort!.desc ? '↓' : '↑'}
                </span>
              </Show>
            </>
          }
        >
          <div class={styles.sortMenu}>
            <For each={sortableColumns()}>
              {col => (
                <button
                  type="button"
                  class={styles.sortMenuItem}
                  data-testid={`table-sort-${col.sortKey}`}
                  data-active={props.sort?.key === col.sortKey ? '' : undefined}
                  onClick={() => chooseSort(col.sortKey!)}
                >
                  <span>{columnLabel(col)}</span>
                  <Show when={props.sort?.key === col.sortKey}>
                    <span class={styles.sortIndicator} aria-hidden="true">
                      {props.sort!.desc ? '↓' : '↑'}
                    </span>
                  </Show>
                </button>
              )}
            </For>
          </div>
        </Popover>
      </Show>
      {/* Group toggle (rowGroup) — table view only, since cards never group.
            The icon shows the action on offer (ui-standards › conventions:
            toggle icons show the next action): group while flat, ungroup
            while grouped. Writes `undefined` to turn off, so off is the
            default layer and "Reset table to default" covers it. */}
      <Show when={props.rowGroup && props.setConfig && viewMode() === 'table'}>
        <button
          type="button"
          class={`${styles.controlButton} ${grouped() ? styles.controlButtonActive : ''}`}
          data-testid="table-group-toggle"
          aria-pressed={grouped()}
          aria-label={props.rowGroup!.label()}
          title={props.rowGroup!.label()}
          onClick={() =>
            props.setConfig?.('groupRows', grouped() ? undefined : true)
          }
        >
          {grouped() ? <UngroupItemsIcon /> : <GroupItemsIcon />}
        </button>
      </Show>
      {/* View toggle — a single Card-view control matching the other icon
            controls (no border): grey when in table view, blue when card view
            is active; clicking flips between the two. Above the compact
            breakpoint only (below it the table is always card, so it's
            hidden). Opt-in per table (showCardToggle) and needs setConfig to
            persist the choice. */}
      <Show when={props.showCardToggle && !isCompact() && props.setConfig}>
        <button
          type="button"
          class={`${styles.controlButton} ${viewMode() === 'card' ? styles.controlButtonActive : ''}`}
          data-testid="table-view-toggle"
          aria-pressed={viewMode() === 'card'}
          aria-label={t('table.view-cards')}
          title={t('table.view-cards')}
          onClick={() =>
            props.setConfig?.(
              'viewMode',
              viewMode() === 'card' ? 'table' : 'card'
            )
          }
        >
          <CardViewIcon />
        </button>
      </Show>
      {/* Columns — the per-column panel (show / move / pin;
            ui-standards § tables → column management: one predictable place,
            headers stay clean). Only when the page wired config controls
            (setConfig present); otherwise there's nothing to configure — and
            only when the panel would have a row to show. A table whose every
            column is STRUCTURAL (meta.hideFromColumnSettings) lists none, and
            an empty panel offering Show all / Hide all over nothing is a dead
            control; the Settings popover beside it still carries density,
            full-screen and Reset table to default. */}
      <Show
        when={props.setConfig && listedColumnIds(table, viewMode()).length > 0}
      >
        <Popover
          placement="bottom-end"
          trigger={<Columns3CogIcon />}
          triggerLabel={t('table.edit-columns')}
          triggerProps={{ title: t('table.edit-columns') }}
          // The panel's contents carry ids (`table-show-all-columns`, …); so
          // must what opens them (e2e/TESTIDS.md § Shared ids).
          triggerTestId="table-columns"
          triggerClass={styles.controlButton}
          class={styles.controlPopover}
        >
          <ColumnSettings
            table={table}
            setConfig={props.setConfig}
            viewMode={viewMode()}
          />
        </Popover>
      </Show>
      {/* Settings — table-wide settings (the Density radio, Reset table to
            default, save-as-global-default), split from the per-column panel
            per the spec's two-control toolbar. */}
      <Show when={props.setConfig}>
        <Popover
          placement="bottom-end"
          trigger={<SettingsIcon />}
          triggerLabel={t('table.settings')}
          triggerProps={{ title: t('table.settings') }}
          // The panel's CONTENTS carry ids; so must what opens them, or a test
          // has to find this button by its translated title — which also
          // collides with the nav's own Settings entry (e2e/TESTIDS.md).
          triggerTestId="table-settings"
          triggerClass={styles.controlButton}
          class={styles.controlPopover}
        >
          <TableSettings
            table={table}
            config={props.config}
            density={viewDensity()}
            setConfig={props.setConfig}
            onReset={resetConfig}
            resetDisabled={props.configIsDefault}
            orderChanged={columnOrderChanged()}
            anyColumnHidden={anyColumnHidden()}
            anyColumnSized={anyColumnSized()}
            anyColumnPinned={anyColumnPinned()}
            onSaveGlobalDefault={props.onSaveGlobalDefault}
            saveGlobalDefaultReason={props.saveGlobalDefaultReason}
            // Rows per page lives here now, not in the footer (which is the
            // pager alone). Passed straight through from the page's pagination
            // state — the table owns no page state of its own.
            pageSize={props.pagination?.pageSize}
            pageSizes={props.pagination?.pageSizes}
            onPageSizeChange={props.pagination?.onPageSizeChange}
          />
        </Popover>
      </Show>
      {/* Full-screen — a shell-level mode (hides menu/footer). Not every host can host it
            (e.g. a table inside a modal), so a caller opts out with showFullScreen={false};
            the card-switch + columns/settings controls above still render. Inside a
            dialog it's off unless asked for (see showFullScreen above). */}
      <Show when={showFullScreen()}>
        <button
          type="button"
          class={`${styles.fullScreenButton} ${fullScreen() ? styles.controlButtonActive : ''}`}
          aria-label={t('table.toggle-full-screen')}
          data-testid="table-fullscreen"
          title={t('table.toggle-full-screen')}
          onClick={() => setFullScreen(!fullScreen())}
        >
          {fullScreen() ? <MinimiseIcon /> : <MaximiseIcon />}
        </button>
      </Show>
    </div>
  );

  return (
    // data-datatable: a stable, un-hashed styling hook so a fill-body page can
    // full-bleed the table from its own CSS module (Page.module.css) — a
    // descendant selector can't name this .root class across CSS Modules.
    <div
      ref={rootEl}
      class={`${styles.root} ${overlay() ? styles.fullScreen : ''}`}
      data-datatable
      style={
        props.minBodyRem != null
          ? { 'min-block-size': `${props.minBodyRem}rem` }
          : undefined
      }
      data-no-toolbar={hasToolbar() ? undefined : ''}
      // Body-cell block alignment (see `cellAlign`). Only the opt-in is
      // stamped; the default stays the UA's `middle` on .td.
      data-cell-align={props.cellAlign === 'start' ? 'start' : undefined}
      // Content height, for a host that scrolls the table together with what
      // sits below it (see `fitContent`). Card view only — a row view's
      // horizontal scrolling needs the box.
      data-fit-content={
        props.fitContent && viewMode() === 'card' ? '' : undefined
      }
      // The dialog's main line table (see `dialogTable`) — read by the
      // Dialog's full-screen rules, nothing here.
      data-dialog-table={props.dialogTable ? '' : undefined}
    >
      {/* The table toolbar (ui-standards § tables): one bar above the scroll
          area — the page-composed filter bar inline-start, the control cluster
          inline-end. Outside the scroll region, so it never scrolls with the
          table content and doesn't collide with the scroll box's rounded
          border. Skipped entirely when the controls are mounted elsewhere
          (controlsMount) and there are no filters — an empty bar would spend a
          row, and its bottom hairline would draw a line under nothing. */}
      <Show when={hasToolbar()}>
        <div class={styles.toolbar}>
          {/* Filter bar slot — the page's <FilterBar>, living WITH the table
              (ui-standards § tables → filtering), not in the page header. Pure
              placement: filter state stays page-owned. */}
          <Show when={filters()}>
            <div class={styles.toolbarFilters}>{filters()}</div>
          </Show>
          {/* The row count — the one fact the visible rows cannot supply once a
              set runs past a page, and free here: this row exists whatever the
              data does, and it sits beside the filters that change the number.
              Read from `pagination.total`, so any paginated table shows it
              without the host passing anything extra. */}
          <Show when={showsRowCount()}>
            <span class={styles.toolbarCount} data-testid="table-row-count">
              {props.pagination?.totalLabel?.(props.pagination.total ?? 0) ??
                tPlural('pagination.rows-total', props.pagination?.total ?? 0)}
            </span>
          </Show>
          <Show when={!props.controlsMount}>{controls()}</Show>
        </div>
      </Show>
      {/* Controls lifted into the host's own chrome row (see controlsMount).
          A Portal, so they keep this table's reactive owner and context —
          the popovers and the view toggle behave identically there. */}
      <Show when={props.controlsMount}>
        {mount => <Portal mount={mount()}>{controls()}</Portal>}
      </Show>
      {/* While a column is being dragged, a transparent layer covers the page
          (#1890). A hand drifts down over the rows as it drags, and each row
          and cell the pointer crossed ran its hover styles and its clipped-
          text check, which reads layout mid-drag. The layer takes the pointer
          instead (TanStack follows the drag on the document, which the layer's
          events still reach) and keeps the resize cursor showing. */}
      <Show when={resizeActive()}>
        <div class={styles.resizeOverlay} aria-hidden="true" />
      </Show>
      {/* tableArea fills the remaining height between the toolbar and the
          footer bar, so the scroll box inside it is full-height even for a
          short list. */}
      <div class={styles.tableArea}>
        {/* The refetch indicator for a table whose control cluster renders
            NOWHERE — no toolbar row, and not lifted into a host's chrome. */}
        <Show when={floatingRefetch()}>
          <span class={styles.floatingLoading}>{refetchSpinner()}</span>
        </Show>
        <Show when={showsEmptyPage()}>
          <div class={styles.emptyPage}>{emptyPage()}</div>
        </Show>
        <div
          class={styles.tableScroll}
          ref={scrollBox}
          // Hidden rather than unmounted, so its measurements and scroll
          // state carry on once rows arrive.
          hidden={showsEmptyPage()}
          tabIndex={scrollTabStop() ? 0 : undefined}
          data-view={viewMode()}
          data-empty={table.getRowModel().rows.length === 0 ? '' : undefined}
          data-hidden-left={hiddenLeft() ? '' : undefined}
          data-hidden-right={hiddenRight() ? '' : undefined}
          // The frozen blocks' widths, for the unpinned cells' scroll margin
          // (frozenWidths). Physical, like the pinning (the leading column pins
          // physical-left in either direction). Table view only: cards pin
          // nothing.
          style={
            viewMode() === 'table'
              ? {
                  '--frozen-left': `${frozenWidths().left}px`,
                  '--frozen-right': `${frozenWidths().right}px`,
                }
              : undefined
          }
          onScroll={syncHiddenEdges}
        >
          {/* One <table> for BOTH views — card view is now rows in the SAME
              table (each card is a full-width <tr>), so columns/scroll/selection
              are shared. The header row is table-view only (hidden in card view:
              a card's fields carry their own labels via LabelledValue). The table
              renders even with NO rows so the column headers stay visible — the
              empty state / spinner sits BELOW it (matching the current app). */}
          {/* KB-S2's "inside a table cell" fact, provided around the TABLE and
              nothing else: a numeric field in a cell moves the caret with the
              arrows instead of stepping its value. Scoped here rather than at the
              root, because the root also holds page-supplied content that is NOT
              in a cell — the FilterBar in the toolbar (whose numeric filter chips
              are NumberFields), the selection bar's actions, the empty slot — and
              those must keep stepping. Provided ONCE for the whole table, never
              per <td> (see inTableCell.ts); <Dialog> resets it, so a line editor
              opened from a row does not inherit it. */}
          <InTableCellContext.Provider value={true}>
            <table
              class={styles.table}
              data-density={viewDensity()}
              ref={tableEl}
              /*
               * The table is the list's ONE tab stop and the keyboard's
               * landing place (KB-N1; KB-T1 permits only 0 and -1, and KB-T2
               * keeps cells out of the tab order — the rows carry -1, see
               * TableRow). From here ArrowDown moves to the first row.
               */
              tabindex={rowNavigation() ? 0 : undefined}
              /*
               * KB-N1's rung. `on:keydown` (a real listener on this element),
               * not the delegated `onKeyDown`: Solid delegates keydown at
               * `document`, so a delegated handler runs after the event
               * already reached there and could not stop the window-level
               * Escape tail.
               *
               * Consumes with preventDefault AND stopPropagation, because
               * stopPropagation alone does not CONSUME Escape — and without
               * the preventDefault, clearing row focus inside a line-edit
               * modal would ALSO let the UA close request through and shut the
               * modal, losing the draft. Arrow keys prevent the default page
               * scroll for the same reason the highlight moves instead.
               */
              on:keydown={event => {
                // Any key ends the seeded state, matched or not: the user is
                // driving the table now, so its focus ring is theirs again.
                setFocusSeeded(false);
                if (!rowNavigation()) return;
                if (!rowFocus.handleKey(event, rowKeys())) return;
                event.preventDefault();
                event.stopPropagation();
              }}
              // …as does focus leaving, so a Tab back onto the table shows the
              // ring: by then this is a focus the user performed.
              onFocusOut={() => setFocusSeeded(false)}
              data-focus-seeded={focusSeeded() ? '' : undefined}
            >
              <Show when={viewMode() === 'table'}>
                <thead>
                  <For each={table.getHeaderGroups()}>
                    {headerGroup => (
                      <tr>
                        {/* The expander column's header: expand or collapse
                          every group with more than one row. */}
                        <Show when={grouped()}>
                          <th
                            class={`${styles.th} ${styles.selectCell} ${styles.expanderCell}`}
                            data-pinned="left"
                            data-frozen-edge={
                              leadingIsFrozenEdge() && !props.enableSelection
                                ? 'left'
                                : undefined
                            }
                            style={leadingPinnedStyle(0)}
                          >
                            <Show when={expandableGroups().length > 0}>
                              <button
                                type="button"
                                class={styles.groupExpander}
                                data-testid="table-expand-all-groups"
                                aria-expanded={allGroupsExpanded()}
                                aria-label={
                                  allGroupsExpanded()
                                    ? t('table.collapse-all-groups')
                                    : t('table.expand-all-groups')
                                }
                                title={
                                  allGroupsExpanded()
                                    ? t('table.collapse-all-groups')
                                    : t('table.expand-all-groups')
                                }
                                data-expanded={
                                  allGroupsExpanded() ? '' : undefined
                                }
                                onClick={toggleAllGroups}
                              >
                                <ChevronsDownIcon />
                              </button>
                            </Show>
                          </th>
                        </Show>
                        <Show when={props.enableSelection}>
                          <th
                            class={`${styles.th} ${styles.selectCell}`}
                            data-pinned="left"
                            data-frozen-edge={
                              leadingIsFrozenEdge() ? 'left' : undefined
                            }
                            style={leadingPinnedStyle(grouped() ? 1 : 0)}
                          >
                            {/* Partial selection (some rows on this page, not
                              all) shows the indeterminate dash (ui-standards
                              § tables → row selection). From indeterminate the
                              next click clears (→ select none), not select-all:
                              any active selection (indeterminate OR all) toggles
                              off; only an empty selection selects all. NOT
                              TanStack's default handler, which keys off the
                              native box's post-click checked value and so goes
                              indeterminate → all. */}
                            <BareCheckbox
                              class={styles.selectBox}
                              aria-label={t('table.select-all')}
                              data-testid="select-all-rows-checkbox"
                              disabled={props.selectionDisabled}
                              checked={table.getIsAllRowsSelected()}
                              indeterminate={table.getIsSomeRowsSelected()}
                              onChange={e => {
                                const anySelected =
                                  table.getIsAllRowsSelected() ||
                                  table.getIsSomeRowsSelected();
                                table.toggleAllRowsSelected(!anySelected);
                                // The native click already flipped the DOM box;
                                // when the controlled `checked` value doesn't
                                // change (OFF from indeterminate, or a page
                                // whose onSelectionChange narrows select-all
                                // to nothing), Solid's binding never re-runs
                                // to undo it. Put the box back to what the
                                // selection now holds, not what was asked for.
                                e.currentTarget.checked =
                                  table.getIsAllRowsSelected();
                              }}
                            />
                          </th>
                        </Show>
                        {/* Skip a card-only column's header cell (meta.hideOnTable);
                          TanStack still holds every column — see showInTableView. */}
                        <For each={headerGroup.headers}>
                          {header => (
                            <Show
                              when={showInTableView(header.column.columnDef)}
                            >
                              <HeaderCell
                                header={header}
                                pinnedStyle={pinnedStyle}
                                frozenEdge={frozenEdge}
                                onAutoFit={autoFitColumn}
                                onResizeStart={startColumnResize}
                                columnWidth={columnWidth}
                              />
                            </Show>
                          )}
                        </For>
                      </tr>
                    )}
                  </For>
                </thead>
              </Show>
              <tbody>
                {/* Rows only when populated; the empty/loading state renders
                  below the table so the headers stay visible. Table view → one
                  <TableRow> per row; card view → one full-width card <tr> per row
                  (CardView), so both live in the same <table>. */}
                <Show when={table.getRowModel().rows.length > 0}>
                  <Switch>
                    <Match when={viewMode() === 'card'}>
                      <CardView
                        table={table}
                        cardGroups={props.cardGroups}
                        enableSelection={props.enableSelection ?? false}
                        selectionDisabled={props.selectionDisabled ?? false}
                        onRowClick={props.onRowClick}
                        rowClickable={props.rowClickable}
                        rowHref={props.rowHref}
                        rowTone={row =>
                          (props.cardTone ?? props.rowTone)?.(row)
                        }
                        rowFocus={row =>
                          rowNavigation()
                            ? {
                                // Lazy, for the reason TableRow's prop doc
                                // gives.
                                focused: () => rowFocus.focusedKey() === row.id,
                                onFocus: () => rowFocus.setFocused(row.id),
                              }
                            : undefined
                        }
                        rowState={props.rowState}
                      />
                    </Match>
                    <Match when={viewMode() === 'table'}>
                      <For each={displayRows()}>
                        {row => (
                          <TableRow
                            row={row}
                            rowFocus={
                              rowNavigation()
                                ? {
                                    // LAZY. Reading the signals as this object
                                    // is built makes Solid memoize the whole
                                    // prop expression, and the row's own
                                    // onFocus then reads it from a bare native
                                    // listener with no owner in scope. See
                                    // TableRow's prop doc.
                                    focused: () =>
                                      rowFocus.focusedKey() === row.id,
                                    onFocus: () => rowFocus.setFocused(row.id),
                                  }
                                : undefined
                            }
                            enableSelection={props.enableSelection ?? false}
                            expander={grouped()}
                            selectionDisabled={props.selectionDisabled ?? false}
                            onRowClick={props.onRowClick}
                            rowClickable={props.rowClickable}
                            rowHref={props.rowHref}
                            rowState={props.rowState}
                            rowTone={props.rowTone}
                            rowTint={props.rowTint}
                            rowAccent={props.rowAccent}
                            pinnedStyle={pinnedStyle}
                            leadingPinnedStyle={leadingPinnedStyle}
                            frozenEdge={frozenEdge}
                            leadingIsFrozenEdge={leadingIsFrozenEdge()}
                            groupPosition={groupPosition}
                            cellVisible={cell =>
                              showInTableView(cell.column.columnDef)
                            }
                          />
                        )}
                      </For>
                    </Match>
                  </Switch>
                </Show>
              </tbody>
              {/* Footer band (table view only) — rendered iff a column declares
                  a `footer` (e.g. a summed total, see the inbound Financial
                  tab). Mirrors the header row's structure: a leading blank cell
                  under the selection column, then one cell per active-tab
                  column carrying its own align. The `footer` render fn owns the
                  content (a string, or a rendered component). */}
              <Show
                when={
                  viewMode() === 'table' &&
                  hasFooter() &&
                  table.getRowModel().rows.length > 0
                }
              >
                <tfoot>
                  <For each={table.getFooterGroups()}>
                    {footerGroup => (
                      <tr>
                        <Show when={grouped()}>
                          <td
                            class={`${styles.tf} ${styles.selectCell}`}
                            aria-hidden="true"
                          />
                        </Show>
                        <Show when={props.enableSelection}>
                          <td
                            class={`${styles.tf} ${styles.selectCell}`}
                            aria-hidden="true"
                          />
                        </Show>
                        <For each={footerGroup.headers}>
                          {header => (
                            <Show
                              when={showInTableView(header.column.columnDef)}
                            >
                              <td
                                class={styles.tf}
                                data-align={header.column.columnDef.meta?.align}
                                data-divider-end={
                                  header.column.columnDef.meta?.dividerEnd
                                    ? ''
                                    : undefined
                                }
                                data-testid={`footer-${header.column.id}`}
                              >
                                {renderTemplate(
                                  header.column.columnDef.footer,
                                  header.getContext()
                                )}
                              </td>
                            </Show>
                          )}
                        </For>
                      </tr>
                    )}
                  </For>
                </tfoot>
              </Show>
            </table>
          </InTableCellContext.Provider>
          {/* Empty / initial-loading state — a sibling BELOW the table so the
                column headers above stay visible (matching the current app). The
                bordered box is dropped while empty (data-empty on tableScroll).
                Loading with no rows shows the spinner; a settled empty list shows
                the "nothing here" empty state. */}
          <Show when={table.getRowModel().rows.length === 0}>
            <div
              class={styles.emptyBody}
              data-plain={props.emptyGraphic === false ? '' : undefined}
            >
              <Show
                when={props.loading}
                fallback={
                  <EmptyState
                    data-testid="nothing-here"
                    title={props.emptyTitle}
                    graphic={props.emptyGraphic !== false}
                    message={props.emptyMessage ?? t('table.no-results')}
                  >
                    {props.empty}
                  </EmptyState>
                }
              >
                <Spinner center data-testid="table-loading" />
              </Show>
            </div>
          </Show>
        </div>
      </div>
      {/* TableFooter — ONE footer bar owned by the table (ui-standards §
          tables → pagination: pagination and the selection zone share a single
          footer pinned to the bottom of the table area; nothing floats over
          the rows). Reuses the ContentFooter layout bar, a flex-shrink:0 child
          of the table's column, below the scroll box — so it never scrolls
          away and the last data row is never covered. Two faces, swapped
          whole (the OMS idiom):
            default        → the pager (when `pagination` is passed);
            rows selected  → "N selected" + the page's gated bulk actions
                             (`selectionActions`) + Clear.
          State stays page-owned (kdd/table-state) — only the controls render
          here. Pages not yet migrated (no selectionActions) keep their own
          Page-level selection footer and this bar just shows the pager.
          A `conditional` pager (spec/ui-standards § tables → pagination) can
          also ask for NO footer at all — its zero-row state — and the bar goes
          with it: the band's border and padding are drawn here, so leaving it
          behind would show an empty strip where the pager used to be. A live
          selection still brings the bar back (it is the selection's own
          face). */}
      <Show when={paginationVisible() || selectionBarActive()}>
        <ContentFooter
          class={styles.tableFooter}
          testId={selectionBarActive() ? 'actions-footer' : 'table-footer'}
        >
          <Show
            when={selectionBarActive()}
            fallback={
              <Show when={paginationVisible()}>
                {/* Spread the LIVE prop object (not a <Show>-accessor
                    snapshot): the page recreates props.pagination whenever
                    offset/total change, and a JSX spread of props.pagination
                    stays reactive so Pagination sees the new offset/total. A
                    `{...accessor()}` snapshot would freeze the pager on its
                    first values (offset never advances). */}
                <Pagination {...props.pagination!} />
              </Show>
            }
          >
            <strong data-testid="selected-rows-count">
              {selectedCount()} {t('label.selected')}
            </strong>
            {props.selectionActions}
            <ContentFooterActions>
              <Button
                variant="secondary"
                icon={<CloseIcon />}
                onClick={() => props.onSelectionChange?.([])}
              >
                {t('label.clear-selection')}
              </Button>
            </ContentFooterActions>
          </Show>
        </ContentFooter>
      </Show>
    </div>
  );
}
