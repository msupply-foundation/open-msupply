import {
  createMemo,
  createResource,
  createSignal,
  Show,
  Suspense,
  type Component,
  type JSX,
} from 'solid-js';
import type { CellContext } from '@tanstack/solid-table';
import { useNavigate, useParams, useSearchParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { useUrlQueryState } from '@/list/urlQueryState';
import {
  DEFAULT_PAGE_SIZE,
  initialPageSize,
  rememberPageSize,
} from '@/list/pageSize';
import { clampPageOffset, settledTotal } from '@/list/clampPageOffset';
import { pagedNext, rowAfter } from '@/list/pagedNext';
import { t } from '@/intl';
import { hasPermission } from '@/store/storeContext';
import { Num } from '@/ui/elements/typography/Num';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '@/ui/layout/Header/HeaderButtons';
import { Toolbar } from '@/ui/layout/Header/Toolbar';
import { HeaderToolbar } from '@/ui/layout/Header/HeaderToolbar';
import { createSidePanelOpen } from '@/ui/layout/SidePanel/createSidePanelOpen';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { Button } from '@/ui/elements/buttons/Button';
import { SplitButton } from '@/ui/elements/buttons/SplitButton';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Tabs, TabList, TabPanel } from '@/ui/elements/tabs/Tabs';
import {
  DataTable,
  type Column,
  type SortState,
} from '@/ui/elements/table/DataTable';
import {
  Pagination,
  type PaginationProps,
} from '@/ui/elements/table/Pagination';
import {
  CellMessage,
  CommentHeader,
  getCellDefinition,
} from '@/ui/elements/table/tableHelpers';
import {
  FilterBar,
  FilterTextInput,
  constructFilters,
  type Filter,
} from '@/ui/elements/selectors/FilterBar';
import { MinusCircleIcon, PlusCircleIcon, SidebarIcon } from '@/ui/icons';
import { ContentFooter } from '@/ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '@/ui/layout/ContentFooter/ContentFooterActions';
import { createTableConfig } from '@/api/createTableConfig';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_M, ALT_N } from '@/ui/utils/shortcuts';
import { createDebouncedEdit } from '@/domain/debouncedEdit';
import {
  RequisitionDetail,
  RequisitionDetailLines,
  RequisitionForClipboard,
  RequisitionLineForItem,
  RequisitionLinePrices,
  type RequisitionInfoFragment,
  type RequisitionDetailLineFragment,
  type RequisitionDetailLinesVariables,
  type RequisitionLinePricesVariables,
} from './requisitionDetail.generated';
import {
  DEFAULT_LINE_SORT,
  grandTotal,
  linesVariables,
  noSupplyYet,
  type LineFilter,
  type LineSortKey,
  type LinesUrlState,
} from './requisitionLines';
import { RequisitionDetailContext } from './detailContext.generated';
import {
  addRequisitionFromMasterList,
  saveRequisitionFields,
} from './requisitionUpdate';
import { MasterListPickerModal } from '@/domain/masterList';
import {
  isApprovalBlocked,
  isRequisitionEditable,
} from './requisitionDetailStatus';
import {
  RequisitionToolbar,
  type HeaderEditFields,
} from './RequisitionToolbar';
import { RequisitionStatusFooter } from './RequisitionStatusFooter';
import { ActivityLogPanel } from '@/domain/activityLog';
import {
  applySavedIndicatorValue,
  ProgramIndicatorsTab,
  ProgramIndicatorValues,
} from '@/domain/indicators';
import { RequisitionDocumentsTab } from './RequisitionDocumentsTab';
import { RequisitionSidePanel } from './RequisitionSidePanel';
import { ExportPrintRequisitionAction } from './actions/ExportPrintRequisitionAction';
import { SupplyRequestedAction } from './actions/SupplyRequestedAction';
import {
  DeleteRequisitionLinesAction,
  type DeleteLinesBlock,
} from './actions/DeleteRequisitionLinesAction';
import { RequisitionLineEditModal } from './edit-modal/RequisitionLineEditModal';

// The requisition detail view (spec/requisitions S2): view, header edits
// (customer reference / comment / colour), the side panel (S5), the Documents
// and Log tabs, Export/Print (reports S4), line selection + bulk delete
// (OMS-REG-DIST-06.36–.39), the master-list add (OMS-FUN-DIS-03.19–.21), the
// Supply requested auto-populate (rules § auto-populating), and
// navigation/not-found. The line editor (S4), Create shipment, and the finalise
// action live in their own modules (edit-modal/, RequisitionStatusFooter).
//
// The header and the line table are separate reads: the table holds one page
// of lines, sorted and filtered by the server (rules › server-paginated line
// table) — the stocktake detail's pattern.

type Line = RequisitionDetailLineFragment;

// The server's sort keys (from codegen): a column can only name one the server
// has, and a column without one is not sortable (spec S2 › columns).
type SortKey = LineSortKey;

const DEFAULT_URL_STATE: LinesUrlState = {
  // The item search is the screen's default filter (ui-standards § tables →
  // filtering): seeded present-as-null so its chip is on the bar from the
  // start; stripEmpty keeps it out of the read until typed.
  filter: { itemCodeOrName: null },
  sort: DEFAULT_LINE_SORT,
  offset: 0,
  first: DEFAULT_PAGE_SIZE,
};

// The line table's filters (ui-standards § tables → filtering): the item
// code/name search — the same chip the stocktake detail table keeps to hand.
// A server-side filter, so typing is debounced (the input's default).
const lineFilters: Filter<LineFilter>[] = constructFilters<LineFilter>({
  itemCodeOrName: {
    label: () => t('label.code-or-name'),
    render: props => (
      <FilterTextInput
        label={t('label.code-or-name')}
        placeholder={t('placeholder.search')}
        testId={props.testId}
        value={props.filter().itemCodeOrName?.like ?? ''}
        onInput={value =>
          props.setPartialFilter({
            itemCodeOrName: value ? { like: value } : null,
          })
        }
      />
    ),
  },
});

const RequisitionDetailView: Component = () => {
  const params = useParams<{ storeId: string; requisitionId: string }>();
  const navigate = useNavigate();
  // The active tab persists in the URL (spec S2 § tabs).
  const [searchParams, setSearchParams] = useSearchParams<{ tab?: string }>();
  // Line-table row selection — see the bulk delete below.
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  // The line table's filter, sort and page live in the URL (kdd/url-structure).
  const { query, setQuery } = useUrlQueryState<LinesUrlState>({
    ...DEFAULT_URL_STATE,
    first: initialPageSize(),
  });
  const lineFilter = () => query().filter;
  const sort = (): SortState<SortKey> | undefined => {
    const current = query().sort[0];
    return current
      ? { key: current.key, desc: current.desc ?? false }
      : undefined;
  };
  // A new sort or filter starts again from the first page; the selection is
  // of rows that may no longer be shown, so it clears.
  const onSort = (key: SortKey, desc: boolean) => {
    setQuery({ ...query(), sort: [{ key, desc }], offset: 0 });
    setSelectedIds([]);
  };
  const onFilterChange = (filter: LineFilter) => {
    setQuery({ ...query(), filter, offset: 0 });
    setSelectedIds([]);
  };
  // A header save's whole-record rejection (rules › header edits), and the
  // lines a reasons rejection named — their Reason cells flag
  // (OMS-REG-DIST-06.19) until a save succeeds.
  const [headerError, setHeaderError] = createSignal<string>();
  const [reasonFlaggedIds, setReasonFlaggedIds] = createSignal<Set<string>>(
    new Set()
  );
  const [sidePanelOpen, setSidePanelOpen] = createSidePanelOpen();

  const tableConfig = createTableConfig({
    tableId: 'requisition-detail',
    defaultConfig: {
      // Comment + code are pinned inline-start so the row stays identifiable
      // (and its comment reachable) as the wide column set scrolls.
      base: {
        columnPinning: { left: ['comment', 'code'] },
      },
      compact: {
        viewMode: 'card',
        columnPinning: { left: ['comment', 'code'] },
        columnVisibility: {
          unit: false,
        },
      },
    },
  });

  // The header read. The resource IS the local state: header saves write back
  // with `mutate` (no refetch → no remount). `info()` reads `.latest`
  // NON-suspending so later refetches never re-suspend the <Suspense> and
  // remount the subtree (kdd/solid-reactivity-pitfalls § no remounts).
  const [data, { mutate, refetch }] = createResource(
    () => ({ storeId: params.storeId, id: params.requisitionId }),
    async (variables): Promise<RequisitionInfoFragment | undefined> => {
      const result = await graphqlFetch(RequisitionDetail, variables);
      if (result.kind !== 'success') return undefined;
      return result.data.requisition.__typename === 'RequisitionNode'
        ? result.data.requisition
        : undefined;
    }
  );
  const info = (): RequisitionInfoFragment | undefined => data.latest;

  // The line table's page: its own read, keyed on the serialised variables so
  // identical content never refetches. Waits for the header to find the
  // requisition, and reads `.latest` so a refetch keeps the old page on screen
  // instead of suspending (kdd/solid-reactivity-pitfalls § no remounts).
  const requisitionFound = () => !!gated(data);
  const pageVariables = createMemo<RequisitionDetailLinesVariables>(() =>
    linesVariables(params.storeId, params.requisitionId, query(), query())
  );
  const [linesData, { refetch: refetchLines }] = createResource(
    () => (requisitionFound() ? JSON.stringify(pageVariables()) : false),
    async serialised => {
      const result = await graphqlFetch(
        RequisitionDetailLines,
        JSON.parse(serialised) as RequisitionDetailLinesVariables
      );
      if (result.kind !== 'success') return undefined;
      return result.data;
    }
  );
  const rows = (): Line[] => linesData.latest?.requisitionLines.nodes ?? [];
  const totalCount = (): number =>
    linesData.latest?.requisitionLines.totalCount ?? 0;
  const anySupply = () => !noSupplyYet(linesData.latest?.topSupply.nodes ?? []);

  // A bulk delete can take out the last page's rows: keep the view on a page
  // that still has some (src/list/clampPageOffset.ts).
  clampPageOffset({
    total: () =>
      settledTotal(linesData, page => page.requisitionLines.totalCount),
    offset: () => query().offset,
    pageSize: () => query().first,
    setOffset: offset => setQuery({ ...query(), offset }),
  });

  // The pager rides the screen's bottom bar (the status footer, or the
  // selection bar while rows are ticked), as on the stocktake detail.
  const linePagination = (): PaginationProps => ({
    offset: query().offset,
    pageSize: query().first,
    total: totalCount(),
    onOffsetChange: offset => setQuery({ ...query(), offset }),
    onPageSizeChange: first => {
      rememberPageSize(first);
      setQuery({ ...query(), first, offset: 0 });
    },
  });

  // Store-context gates, fetched once per store, read non-suspending (safe
  // default OFF while unresolved).
  const [context] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(RequisitionDetailContext, { storeId });
      if (result.kind !== 'success') return undefined;
      return result.data;
    }
  );
  const prefs = () => context.latest?.preferences;
  const storePrefs = () => context.latest?.storePreferences;

  const showDoses = () => prefs()?.manageVaccinesInDoses ?? false;
  const showPricing = () => prefs()?.showIndicativePriceInRequisitions ?? false;

  // The pricing grand total needs every line's price and supply quantity: its
  // own read, made only where the store shows pricing (rules › pricing).
  // Keyed on a string: the key reruns on every header save and refetch (it
  // reads the header through requisitionFound), and a fresh object each time
  // would read every line again.
  const [prices, { refetch: refetchPrices }] = createResource(
    () =>
      requisitionFound() &&
      showPricing() &&
      JSON.stringify({ storeId: params.storeId, id: params.requisitionId }),
    async serialised => {
      const result = await graphqlFetch(
        RequisitionLinePrices,
        JSON.parse(serialised) as RequisitionLinePricesVariables
      );
      if (result.kind !== 'success') return undefined;
      return result.data.requisition.__typename === 'RequisitionNode'
        ? grandTotal(result.data.requisition.lines.nodes)
        : undefined;
    }
  );

  // The clipboard copy (rules › copy to clipboard): the whole requisition,
  // every line included, read when the user asks for it.
  const loadForClipboard = async () => {
    const result = await graphqlFetch(RequisitionForClipboard, {
      storeId: params.storeId,
      id: params.requisitionId,
    });
    if (result.kind !== 'success') return undefined;
    return result.data.requisition.__typename === 'RequisitionNode'
      ? result.data.requisition
      : undefined;
  };

  // After anything that changes lines: the header (the remaining-to-supply
  // count, shipments), the page shown, and the price total where it shows.
  const refetchAfterLineChange = () => {
    void refetch();
    void refetchLines();
    if (showPricing()) void refetchPrices();
  };
  const showExcess = () => prefs()?.warningForExcessRequest ?? false;
  // Approval surfaces: the authorisation preference AND the requisition
  // carries an approval state (store-context gates).
  const showApproval = () =>
    (storePrefs()?.responseRequisitionRequiresAuthorisation ?? false) &&
    (info()?.approvalStatus ?? 'NONE') !== 'NONE';
  // Extended requisition columns: a PROGRAM requisition of an extra-fields
  // store; the customer-stock column shows on non-program rows instead.
  const isProgram = () => !!info()?.programName;
  const showExtended = () =>
    isProgram() && (storePrefs()?.extraFieldsInRequisition ?? false);

  const editable = () => {
    const node = info();
    return node ? isRequisitionEditable(node) : false;
  };
  // Without the edit permission the requisition's fields close, and each
  // action its state still allows stays on screen, disabled with this reason
  // (ui-standards/validation.md § permission gating). An action the state
  // closes is disabled or hidden as before, without one.
  const editReason = () =>
    hasPermission('REQUISITION_MUTATE')
      ? undefined
      : t('messages.edit-requisitions-not-allowed');
  const canChange = () => editable() && editReason() === undefined;
  const reasonWhen = (allowed: boolean) => (allowed ? editReason() : undefined);
  // A zero-supply placeholder (OMS-REG-DIST-06.12) on a requisition that can
  // still change: a Finalised one keeps its zero lines, and those need no more
  // work.
  const isOpenPlaceholder = (line: Line) =>
    editable() && line.supplyQuantity === 0;
  // Adding a line (rules › line editing): an editable, non-program (a program
  // requisition's lines are fixed to its master list), non-transferred (the
  // customer's demand is not added to here) requisition.
  const canAdd = () => editable() && !isProgram() && !info()?.linkedRequisition;
  // The editor's Approved figure (spec S4 § read-only figures): the
  // authorisation preference with an Approved status.
  const showApprovedFigure = () =>
    (storePrefs()?.responseRequisitionRequiresAuthorisation ?? false) &&
    info()?.approvalStatus === 'APPROVED';

  // The Indicators tab's data (definitions + this period's values), keyed to
  // the CUSTOMER's reporting identity — the store's record of the customer's
  // report, never the store's own figures (rules › indicator values). Fetched
  // only for a program requisition once its period resolves; the serialised
  // variables are the resource key so identical content never refetches. Read
  // non-suspending so it never remounts the open screen.
  const indicatorVariables = () => {
    const node = info();
    if (!node?.program || !node.period) return false;
    return JSON.stringify({
      storeId: params.storeId,
      programId: node.program.id,
      periodId: node.period.id,
      customerNameId: node.otherPartyId,
    });
  };
  const [indicators, { mutate: mutateIndicators }] = createResource(
    indicatorVariables,
    async serialised => {
      const result = await graphqlFetch(
        ProgramIndicatorValues,
        JSON.parse(serialised)
      );
      if (result.kind !== 'success') return undefined;
      return result.data.programIndicators.nodes;
    }
  );
  // A saved indicator cell goes straight back into the fetched nodes (no
  // refetch → no remount, as the header edits do): the tab's inputs start from
  // what they are handed, so without this the next mount of a cell — stepping
  // to another line, re-entering the tab — would show the pre-edit figure
  // (#957).
  const onIndicatorSaved = (valueId: string, value: string) =>
    mutateIndicators(prev =>
      prev ? applySavedIndicatorValue(prev, valueId, value) : prev
    );
  const indicatorNodes = () => gated(indicators) ?? [];
  // Indicators tab gate (spec S2 § tabs, OMS-REG-DIST-06.13): a non-emergency
  // program requisition of a store-backed customer whose program defines ≥1
  // indicator.
  const showIndicators = () =>
    isProgram() &&
    info()?.isEmergency === false &&
    !!info()?.otherParty.store &&
    indicatorNodes().length > 0;
  // Whether the gate can still flip: the Indicators tab registers only after
  // its read resolves, so until then a deep-linked ?tab=indicators names a
  // tab Kobalte can't select yet.
  const indicatorGateResolving = () => {
    const node = info();
    if (!node) return true;
    if (!node.program) return false;
    return indicators.state !== 'ready' && indicators.state !== 'errored';
  };

  // The line editor (S4): closed, open in add mode, or open on an existing
  // line. One signal drives both.
  const [editorLine, setEditorLine] = createSignal<
    { mode: 'add' } | { mode: 'edit'; line: Line }
  >();
  // Narrowed once, so the editor's initialLine needs no cast (kdd/type-safety).
  const editorInitialLine = () => {
    const entry = editorLine();
    return entry?.mode === 'edit' ? entry.line : undefined;
  };

  // Alt+N — this screen's add action (spec/keyboard KB-R2,
  // OMS-REG-KBD-01.14/.15). Declared by the SCREEN, once, because two controls
  // trigger it: the header SplitButton and the ghost button in the table's
  // empty slot. Each carries `shortcut={ALT_N}` for its badge; neither owns the
  // action. `run` is the single-item add, the split button's default option.
  // Same gate as both controls (canAdd), but reached through `.state` rather
  // than `info()`: that reads `data.latest`, which suspends on the first
  // pending read, and the palette evaluates every action's `disabled()` in its
  // own render (kdd/keyboard-layer).
  createAddAction({
    name: 'button.add-item',
    run: () => setEditorLine({ mode: 'add' }),
    disabled: () => {
      if (data.state !== 'ready' && data.state !== 'refreshing') return true;
      const node = data.latest;
      return (
        !node ||
        !isRequisitionEditable(node) ||
        !!node.programName ||
        !!node.linkedRequisition
      );
    },
    disabledReason: () => reasonWhen(canAdd()),
  });

  // Add from master list (spec S2 § page actions, OMS-FUN-DIS-03.19): the S7
  // picker, a pending choice awaiting its are-you-sure confirmation, and a
  // rejection's fixed-copy notice.
  const [addChoice, setAddChoice] = createSignal('item');
  const [masterListPickerOpen, setMasterListPickerOpen] = createSignal(false);
  const [pendingMasterList, setPendingMasterList] = createSignal<{
    id: string;
    name: string;
  }>();
  const [masterListError, setMasterListError] = createSignal<string>();

  // The Add split button's action: Add item opens the line editor, Add from
  // master list opens the shared picker.
  const onAddAction = (choice: string) => {
    if (choice === 'master-list') setMasterListPickerOpen(true);
    else setEditorLine({ mode: 'add' });
  };

  // The confirmed bulk add (OMS-FUN-DIS-03.20): add, then re-read the line
  // list so the table reflects it; a rejection replaces the confirmation with
  // its fixed copy (OMS-FUN-DIS-03.21).
  const confirmAddFromMasterList = async () => {
    const list = pendingMasterList();
    const node = info();
    if (!list || !node) return;
    setPendingMasterList(undefined);
    const result = await addRequisitionFromMasterList(
      params.storeId,
      node.id,
      list.id
    );
    if (result.kind === 'done') refetchAfterLineChange();
    else if (result.kind === 'error') setMasterListError(result.message);
  };

  // Line-table row selection (OMS-REG-DIST-06.36). Owned by the page (like
  // sort/filter); a non-empty selection swaps the status footer for the
  // bulk-action bar (spec S2 § footer). Checkboxes are always offered — on a
  // blocked requisition the Delete click explains instead (OMS-REG-DIST-06.37).
  // (declared with the table's view state, which clears it.)
  // The standing states the UI mirrors without a server call (rules ›
  // deleting lines): not editable-by-status first, then transfer-linked.
  const deleteBlock = (): DeleteLinesBlock | undefined =>
    !editable()
      ? 'not-editable'
      : info()?.linkedRequisition
        ? 'transferred'
        : undefined;

  // Save & next's walk (OMS-REG-DIST-06.30/.31): the next line after the
  // current one in the table's current sort/filter order, skipping ones already
  // visited this run. Past the end of this page it reads the next pages, and
  // the table follows each page turned (src/list/pagedNext).
  const resolveNextLine = (
    currentLineId: string,
    covered: Set<string>
  ): Promise<Line | undefined> =>
    pagedNext<Line, Line>({
      rows,
      page: () => query(),
      totalCount,
      setOffset: offset => setQuery({ ...query(), offset }),
      fetchPage: async (offset, first) => {
        const result = await graphqlFetch(
          RequisitionDetailLines,
          linesVariables(params.storeId, params.requisitionId, query(), {
            offset,
            first,
          })
        );
        return result.kind === 'success'
          ? result.data.requisitionLines.nodes
          : undefined;
      },
      pick: (pageRows, fromStart) =>
        rowAfter(pageRows, fromStart, line => line.id, currentLineId, covered),
    });

  // The requisition's existing line for an item, on this page or any other
  // (add mode loads it rather than duplicating — D60, OMS-REG-DIST-06.27).
  const findLineForItem = async (itemId: string): Promise<Line | undefined> => {
    const onPage = rows().find(line => line.itemId === itemId);
    if (onPage) return onPage;
    const result = await graphqlFetch(RequisitionLineForItem, {
      storeId: params.storeId,
      requisitionId: params.requisitionId,
      itemId,
    });
    return result.kind === 'success'
      ? result.data.requisitionLines.nodes[0]
      : undefined;
  };

  // ONE debounced buffer for the as-you-type reference (comment rides the
  // same buffer for the side panel).
  const edit = createDebouncedEdit<HeaderEditFields>({
    id: () => info()?.id ?? '',
    initial: () => ({
      theirReference: info()?.theirReference ?? '',
      comment: info()?.comment ?? '',
    }),
    save: patch => void saveField(patch),
  });

  // Header-level save (updateResponseRequisition), spliced back wholesale on
  // success. A rejection surfaces inline beneath the toolbar and — for the
  // reasons guard — flags the offending lines' Reason cells
  // (OMS-REG-DIST-06.19), keeping the entered value in the buffer.
  const saveField = async (patch: Record<string, unknown>): Promise<void> => {
    const node = info();
    if (!node) return;
    const result = await saveRequisitionFields(params.storeId, {
      id: node.id,
      ...patch,
    });
    if (result.kind === 'saved') {
      setHeaderError(undefined);
      setReasonFlaggedIds(new Set<string>());
      mutate(() => result.node);
    }
    if (result.kind === 'error') {
      setHeaderError(result.message);
      setReasonFlaggedIds(new Set(result.reasonLineIds));
    }
  };

  // --- Read-only line table: one page, sorted and filtered by the server. ---

  // Two client-arithmetic columns (contract › the detail screen): available =
  // initial + incoming + additions − losses − outgoing; months of stock =
  // available ÷ AMC (one decimal, zero without consumption).
  const available = (line: Line) =>
    line.initialStockOnHandUnits +
    line.incomingUnits +
    line.additionInUnits -
    line.lossInUnits -
    line.outgoingUnits;
  const mos = (line: Line) =>
    line.averageMonthlyConsumption === 0
      ? 0
      : available(line) / line.averageMonthlyConsumption;
  const isExcess = (line: Line) =>
    showExcess() && line.requestedQuantity - line.suggestedQuantity >= 1;

  // Dose annotation for a unit quantity on a vaccine item under the doses
  // preference — " (N ds)" (label.doses-short), value × doses-per-unit
  // (treated as 1 when the item has none, so the annotation shows for any
  // vaccine).
  const numWithDoses = (line: Line, value: number): JSX.Element => (
    <>
      <Num value={value} />
      <Show when={showDoses() && line.item.isVaccine}>
        {' '}
        (<Num value={value * (line.item.doses || 1)} /> {t('label.doses-short')}
        )
      </Show>
    </>
  );

  // Spread AFTER getCellDefinition, whose number cell it replaces.
  const dosesCell = (info: CellContext<Line, unknown>): JSX.Element =>
    numWithDoses(info.row.original, info.getValue<number>());

  // App bar breadcrumbs (spec S2): the Distribution truck icon (the group is
  // the icon, not a text crumb), Requisitions, the requisition number.
  const crumbs = (node: RequisitionInfoFragment) => [
    {
      label: t('customer-requisition'),
      to: `/${params.storeId}/distribution/customer-requisition`,
    },
    { label: String(node.requisitionNumber) },
  ];

  // Details | Documents | Log | (gated) Indicators (spec S2 § tabs). An
  // accessor, so the labels re-translate on a language switch and the gated
  // Indicators tab appears as its gate resolves.
  const tabs = () => [
    { value: 'details', label: t('label.details') },
    { value: 'documents', label: t('label.documents') },
    { value: 'log', label: t('label.log') },
    ...(showIndicators()
      ? [{ value: 'indicators', label: t('label.indicators') }]
      : []),
  ];

  // Memoized: DataTable reads this prop from several independent computations,
  // and TanStack keys its internal caches on the array's identity — a plain
  // function would rebuild the ~30 columns once per reader on any gate/locale
  // flip (kdd/solid-reactivity-pitfalls §14; both reference detail views
  // memoize the same way).
  const columns = createMemo((): Column<Line, SortKey>[] => [
    {
      // Pinned first: an affordance revealing the line's full comment.
      c: { key: 'comment' },
      header: () => <CommentHeader />,
      ...getCellDefinition('comment'),
    },
    {
      c: { accessor: line => line.item.code, id: 'code' },
      sortKey: 'itemCode',
      header: () => t('label.code'),
      ...getCellDefinition('itemCode'),
    },
    {
      c: { key: 'itemName' },
      sortKey: 'itemName',
      header: () => t('label.name'),
      // The text "sink" column: its width floor plus no growth cap lets it
      // absorb the slack the narrow numeric columns leave behind.
      ...getCellDefinition('itemName', {
        headerPosition: 'primary',
        wrapLines: 2,
      }),
    },
    {
      c: { accessor: line => line.item.unitName ?? '', id: 'unit' },
      header: () => t('label.unit'),
      ...getCellDefinition('unitName'),
    },
    // Doses per unit — doses preference; a dash for non-vaccine items.
    ...(showDoses()
      ? ([
          {
            c: {
              accessor: line => (line.item.isVaccine ? line.item.doses : '-'),
              id: 'dosesPerUnit',
            },
            header: () => t('label.doses-per-unit'),
            ...getCellDefinition('dosesPerUnit'),
          },
        ] satisfies Column<Line, SortKey>[])
      : []),
    {
      // Our stock on hand — THIS store's current stock of the item.
      c: {
        accessor: line => line.itemStats.stockOnHand,
        id: 'ourSoh',
      },
      sortKey: 'stockOnHand',
      header: () => (
        <span title={t('description.our-soh')}>{t('label.our-soh')}</span>
      ),
      ...getCellDefinition('ourSoh'),
      cell: dosesCell,
    },
    // Their avail. stock — the customer's available stock as requested;
    // NON-program requisitions only (the extended set replaces it).
    ...(!isProgram()
      ? ([
          {
            c: {
              accessor: line => line.availableStockOnHand,
              id: 'customerSoh',
            },
            sortKey: 'availableStockOnHand',
            header: () => (
              <span title={t('description.customer-soh')}>
                {t('label.customer-soh')}
              </span>
            ),
            ...getCellDefinition('customerSoh'),
            cell: dosesCell,
          },
        ] satisfies Column<Line, SortKey>[])
      : []),
    // The extended requisition columns — the customer's reported consumption
    // figures (extra-fields store + program requisition).
    ...(showExtended()
      ? ([
          {
            c: {
              accessor: l => l.initialStockOnHandUnits,
              id: 'initialSoh',
            },
            header: () => (
              <span title={t('description.initial-stock-on-hand')}>
                {t('label.initial-stock-on-hand')}
              </span>
            ),
            ...getCellDefinition('initialSoh'),
            cell: dosesCell,
          },
          {
            c: {
              accessor: l => l.incomingUnits,
              id: 'incoming',
            },
            header: () => t('label.incoming'),
            ...getCellDefinition('incoming'),
            cell: dosesCell,
          },
          {
            c: {
              accessor: l => l.outgoingUnits,
              id: 'outgoing',
            },
            header: () => t('label.outgoing'),
            ...getCellDefinition('outgoing'),
            cell: dosesCell,
          },
          {
            c: {
              accessor: l => l.lossInUnits,
              id: 'losses',
            },
            header: () => t('label.losses'),
            ...getCellDefinition('losses'),
            cell: dosesCell,
          },
          {
            c: {
              accessor: l => l.additionInUnits,
              id: 'additions',
            },
            header: () => t('label.additions'),
            ...getCellDefinition('additions'),
            cell: dosesCell,
          },
          {
            // Derived: initial + incoming + additions − losses − outgoing.
            c: {
              accessor: l => available(l),
              id: 'available',
            },
            header: () => (
              <span title={t('description.available-stock')}>
                {t('label.available')}
              </span>
            ),
            ...getCellDefinition('available'),
            cell: dosesCell,
          },
          {
            c: {
              accessor: l => l.expiringUnits,
              id: 'shortExpiry',
            },
            header: () => t('label.short-expiry'),
            ...getCellDefinition('shortExpiry'),
            cell: dosesCell,
          },
          {
            c: {
              accessor: l => Math.round(l.daysOutOfStock),
              id: 'daysOutOfStock',
            },
            header: () => t('label.days-out-of-stock'),
            ...getCellDefinition('daysOutOfStock'),
          },
          {
            // AMC displays rounded UP (spec S2 › columns).
            c: {
              accessor: l => Math.ceil(l.averageMonthlyConsumption),
              id: 'amc',
            },
            header: () => t('label.amc'),
            ...getCellDefinition('amc'),
            cell: dosesCell,
          },
          {
            // MOS: available ÷ AMC, zero without consumption — the raw figure,
            // so the number cell applies display rounding.
            c: { accessor: l => mos(l), id: 'mos' },
            header: () => t('label.months-of-stock'),
            ...getCellDefinition('mos'),
          },
        ] satisfies Column<Line, SortKey>[])
      : []),
    {
      // The customer's Activity for this line — carried over the requisition
      // transfer (issue 595). Read-only here: the supplier sees what the stock
      // is wanted for, but the choice is the customer's. Blank for a line held
      // for nothing in particular.
      c: { accessor: line => line.campaign?.name ?? '', id: 'activity' },
      header: () => t('label.activity'),
      ...getCellDefinition('activity'),
    },
    {
      c: {
        accessor: line => line.suggestedQuantity,
        id: 'suggested',
      },
      header: () => t('label.suggested'),
      ...getCellDefinition('suggested'),
      cell: dosesCell,
    },
    {
      // Requested — what the customer asked for; under the excess-request
      // preference a request ≥ 1 unit above the suggestion says so in words
      // beneath the quantity ("Above suggested"), not by an icon whose meaning
      // only a screen reader announces (ui-standards tables › cell errors).
      // Requested is a card body field, so the words stay with it on cards.
      c: {
        accessor: line => line.requestedQuantity,
        id: 'requested',
      },
      sortKey: 'requestedQuantity',
      header: () => t('label.customer-requested'),
      // The preset's width + right alignment; the custom cell below overrides
      // its number formatting (the value is pre-formatted with a dose suffix).
      ...getCellDefinition('requested'),
      cell: cellInfo => {
        const line = cellInfo.row.original;
        return (
          <>
            {numWithDoses(line, line.requestedQuantity)}
            <Show when={isExcess(line)}>
              <CellMessage>
                {t('requisition.line-message.above-suggested')}
              </CellMessage>
            </Show>
          </>
        );
      },
    },
    // Approved units + approval comment — the approval gate.
    ...(showApproval()
      ? ([
          {
            c: {
              accessor: l => l.approvedQuantity,
              id: 'approvedQuantity',
            },
            sortKey: 'approvedQuantity',
            header: () => t('label.approved-quantity'),
            ...getCellDefinition('approvedQuantity'),
            cell: dosesCell,
          },
          {
            c: {
              accessor: l => l.approvalComment ?? '',
              id: 'approvalComment',
            },
            header: () => t('label.approval-comment'),
            ...getCellDefinition('approvalComment'),
          },
        ] satisfies Column<Line, SortKey>[])
      : []),
    {
      // Units to supply — the ledger's supply quantity.
      c: {
        accessor: line => line.supplyQuantity,
        id: 'supplyQuantity',
      },
      sortKey: 'supplyQuantity',
      header: () => t('label.supply-quantity'),
      ...getCellDefinition('supplyQuantity'),
      cell: dosesCell,
    },
    // Reason — the line's variance reason; extended gate. Flagged when a
    // header save was rejected for a missing reason (OMS-REG-DIST-06.19): a
    // short message beneath the (usually empty) reason, and the cell ringed
    // (cellTone below) — words on screen, not only the ring (ui-standards
    // tables › cell errors, #1782). Reason is a card BODY field, so the
    // message stays with it on a card; no card-only field is needed.
    ...(showExtended()
      ? ([
          {
            c: { accessor: l => l.reason?.reason ?? '', id: 'reason' },
            header: () => t('label.reason'),
            ...getCellDefinition('reason', {
              cellTone: (line: Line) =>
                reasonFlaggedIds().has(line.id) ? 'error' : undefined,
            }),
            cell: cellInfo => {
              const line = cellInfo.row.original;
              return (
                <>
                  {line.reason?.reason ?? ''}
                  <Show when={reasonFlaggedIds().has(line.id)}>
                    <CellMessage>
                      {t('requisition.line-error.reason-not-provided')}
                    </CellMessage>
                  </Show>
                </>
              );
            },
          },
        ] satisfies Column<Line, SortKey>[])
      : []),
    {
      // Issued — units already on shipments (the ledger).
      c: {
        accessor: line => line.alreadyIssued,
        id: 'alreadyIssued',
      },
      sortKey: 'alreadyIssued',
      header: () => (
        <span title={t('description.already-issued')}>
          {t('label.already-issued')}
        </span>
      ),
      ...getCellDefinition('alreadyIssued'),
      cell: dosesCell,
    },
    {
      // Remaining — the ledger's remainder (never negative).
      c: {
        accessor: line => line.remainingQuantityToSupply,
        id: 'remaining',
      },
      sortKey: 'remainingQuantityToSupply',
      header: () => (
        <span title={t('description.remaining-to-supply')}>
          {t('label.remaining-to-supply')}
        </span>
      ),
      ...getCellDefinition('remaining'),
      cell: dosesCell,
    },
    // Indicative pricing — the preference. Per-unit shows a dash when
    // priceless; the line total is per-unit × UNITS TO SUPPLY (zero when
    // priceless).
    ...(showPricing()
      ? ([
          {
            c: {
              accessor: line => line.pricePerUnit ?? '',
              id: 'pricePerUnit',
            },
            header: () => (
              <span title={t('description.indicative-price-per-unit')}>
                {t('label.indicative-price-per-unit')}
              </span>
            ),
            ...getCellDefinition('pricePerUnit'),
          },
          {
            c: {
              accessor: line => (line.pricePerUnit ?? 0) * line.supplyQuantity,
              id: 'indicativePrice',
            },
            header: () => (
              <span title={t('description.indicative-price')}>
                {t('label.indicative-price')}
              </span>
            ),
            ...getCellDefinition('indicativePrice'),
          },
        ] satisfies Column<Line, SortKey>[])
      : []),
  ]);

  return (
    <Suspense fallback={<Spinner center />}>
      {/* NON-keyed Show: every save sets a fresh node object; a keyed Show
          would remount the page and drop focus. */}
      <Show
        when={info()}
        fallback={
          <Show when={!data.loading} fallback={<Spinner center />}>
            {/* Not found — or another store's, indistinguishable on the wire —
                a blocking notice returning to the list (spec S6). */}
            <ConfirmDialog
              open
              title={t('error.requisition-not-found')}
              message={t('messages.click-to-return-to-requisitions')}
              onConfirm={() =>
                navigate(
                  `/${params.storeId}/distribution/customer-requisition`,
                  { replace: true }
                )
              }
              onClose={() =>
                navigate(
                  `/${params.storeId}/distribution/customer-requisition`,
                  { replace: true }
                )
              }
            />
          </Show>
        }
      >
        {node => (
          // The <Tabs> root wraps the Page from outside (its display: contents
          // keeps the flex chain intact): the strip renders in the Header, the
          // panels in the body. The active tab persists in the URL.
          <Tabs
            value={searchParams.tab ?? 'details'}
            onValueChange={tab => {
              // While a deep-linked ?tab=indicators is waiting on its gate,
              // Kobalte reports a fallback to the first tab — swallow it so
              // the fallback never clobbers the URL; once the gate flips the
              // requested tab registers and is selected. A requisition whose
              // gate settles closed corrects the URL through this same path.
              if (
                searchParams.tab === 'indicators' &&
                tab !== 'indicators' &&
                indicatorGateResolving()
              )
                return;
              setSearchParams({ tab });
            }}
          >
            <Page
              fillBody
              sidePanelOpen={sidePanelOpen()}
              sidePanelTitle={t('heading.details')}
              onSidePanelClose={() => setSidePanelOpen(false)}
              sidePanelContent={
                <RequisitionSidePanel
                  storeId={params.storeId}
                  node={node()}
                  editable={canChange()}
                  isProgram={isProgram()}
                  showPricing={showPricing()}
                  // Non-suspending: its first read starts once the store
                  // context resolves, under an already-open screen.
                  grandTotal={gated(prices)}
                  loadForClipboard={loadForClipboard}
                  edit={edit}
                  onSaveField={patch => void saveField(patch)}
                />
              }
              header={
                <Header>
                  {/* The Distribution truck (ui-surface S3) rides the shell's
                      section glyph — see RequisitionsList. */}
                  <Breadcrumb crumbs={crumbs(node())} />
                  {/* Every control here collapses to its icon on a narrow
                    viewport (`collapsible="narrow"`, label kept as the
                    accessible name and repeated as a tooltip — the outbound
                    header's tier). Labelled, this cluster needs more width
                    than a tablet's header has left beside the breadcrumb, so
                    it wrapped onto a row of its own — and on a short screen
                    that row costs table rows, which are worth more. */}
                  <HeaderButtons>
                    {/* Add — a split of Add item (the line editor, S4) and Add
                      from master list (the shared S7 picker). The whole
                      control is disabled on a read-only, program, or
                      transfer-linked requisition (spec S2 § page actions). */}
                    <SplitButton
                      icon={<PlusCircleIcon />}
                      collapsible="narrow"
                      testId="add-item-button"
                      disabled={!canAdd() || editReason() !== undefined}
                      disabledReason={
                        canAdd()
                          ? editReason()
                          : t('error.cannot-add-items-to-requisition')
                      }
                      value={addChoice()}
                      onValueChange={setAddChoice}
                      shortcut={ALT_N}
                      onAction={onAddAction}
                      options={[
                        { value: 'item', label: t('button.add-item') },
                        {
                          value: 'master-list',
                          label: t('button.add-from-master-list'),
                        },
                      ]}
                    />
                    {/* Supply requested — the auto-populate (rules §
                      auto-populating). Presents as Supply APPROVED when the
                      requisition carries an approval status (the server
                      writes the approved figures then); disabled while not
                      editable. onApplied re-reads the line list (the new
                      supply quantities). */}
                    <SupplyRequestedAction
                      storeId={params.storeId}
                      requisitionId={node().id}
                      toApproved={node().approvalStatus !== 'NONE'}
                      disabled={!editable()}
                      disabledReason={reasonWhen(editable())}
                      onApplied={refetchAfterLineChange}
                    />
                    {/* Export/Print — a read, offered on every status. */}
                    <ExportPrintRequisitionAction requisitionId={node().id} />
                    {/* More — reopens the side panel; shown only while closed. */}
                    <Show when={!sidePanelOpen()}>
                      <Button
                        variant="secondary"
                        icon={<SidebarIcon />}
                        collapsible="narrow"
                        title={t('button.more')}
                        data-testid="open-detail-panel-button"
                        // createSidePanelOpen registers Alt+M; this is the
                        // control that advertises it.
                        shortcut={ALT_M}
                        onClick={() => setSidePanelOpen(true)}
                      >
                        {t('button.more')}
                      </Button>
                    </Show>
                  </HeaderButtons>
                  {/* The header field cluster (ui-standards → HeaderToolbar):
                    each field labelled above its small control, sharing the
                    row per its FormRowItem weight and wrapping as a unit. The
                    disabled-store notice rides the cluster's end as a compact
                    chip (the internal-orders pattern — same locale key). */}
                  <HeaderToolbar
                    alert={
                      <Show when={node().otherParty.store?.isDisabled}>
                        <Alert severity="info" compact>
                          {t('info.cannot-edit-disabled-store')}
                        </Alert>
                      </Show>
                    }
                  >
                    <RequisitionToolbar
                      node={node()}
                      editable={canChange()}
                      showApproval={showApproval()}
                      edit={edit}
                    />
                  </HeaderToolbar>
                  {/* A header save's whole-record rejection (reasons guard /
                    emergency cap — rules › header edits) keeps its own
                    full-width row beneath the cluster: it is record-level and
                    transient, more than the compact alert chip slot is
                    documented to hold (the internal-orders ancillary banner's
                    row treatment — see ui-migration-report.md decision 1). */}
                  <Show when={headerError()}>
                    <Toolbar>
                      <Alert severity="error">{headerError()}</Alert>
                    </Toolbar>
                  </Show>
                  {/* The tab strip is the Header's LAST child, so it claims the
                    header's bottom edge (ui/docs/PAGES.md § tabs — the <Tabs>
                    root wraps the Page frame from outside). */}
                  <TabList tabs={tabs()} />
                </Header>
              }
              contentFooter={
                // Bulk-action bar while lines are selected (spec S2 § footer);
                // otherwise the requisition's status footer — clearing the
                // selection restores it.
                <Show
                  when={selectedIds().length > 0}
                  fallback={
                    <RequisitionStatusFooter
                      storeId={params.storeId}
                      node={node()}
                      editable={editable()}
                      editReason={editReason()}
                      anySupply={anySupply()}
                      pagination={linePagination()}
                      // ONLY approval blocking → the status button shows disabled
                      // instead of hiding (spec S2 § footer).
                      approvalBlocked={
                        node().status === 'NEW' &&
                        !node().otherParty.store?.isDisabled &&
                        isApprovalBlocked(node())
                      }
                      // A finalise is an order-level save: splice the returned
                      // node back (the indicator advances, the whole screen
                      // re-renders read-only through the shared editability
                      // gate).
                      onSaved={saved => mutate(() => saved)}
                      onReasonsNotProvided={ids =>
                        setReasonFlaggedIds(new Set(ids))
                      }
                    />
                  }
                >
                  <ContentFooter>
                    <strong data-testid="selected-rows-count">
                      {selectedIds().length} {t('label.selected')}
                    </strong>
                    {/* On a read-only or transfer-linked requisition the click
                      explains why it can't proceed rather than confirming
                      (OMS-REG-DIST-06.37). onDeleted clears the selection
                      (unmounting this bar) and re-reads the line list
                      (OMS-REG-DIST-06.36). */}
                    <DeleteRequisitionLinesAction
                      storeId={params.storeId}
                      selectedIds={selectedIds}
                      blocked={deleteBlock}
                      disabledReason={reasonWhen(deleteBlock() === undefined)}
                      onDeleted={() => {
                        setSelectedIds([]);
                        refetchAfterLineChange();
                      }}
                    />
                    {/* The pager rides the selection face as well: ticking a
                        row must not strip the way to the rest of the lines. */}
                    <Pagination {...linePagination()} inBar />
                    <ContentFooterActions>
                      <Button
                        variant="secondary"
                        icon={<MinusCircleIcon />}
                        onClick={() => setSelectedIds([])}
                      >
                        {t('label.clear-selection')}
                      </Button>
                    </ContentFooterActions>
                  </ContentFooter>
                </Show>
              }
            >
              <TabPanel value="details">
                <DataTable
                  columns={columns()}
                  rows={rows()}
                  rowKey={line => line.id}
                  // The pager is in the bottom bar: `page` lets the table go
                  // back to its first row when the page changes.
                  page={linePagination()}
                  // Filters live in the table's own toolbar (ui-standards §
                  // tables → filtering), never the page header.
                  filters={
                    <FilterBar
                      filters={lineFilters}
                      filter={lineFilter()}
                      onChange={onFilterChange}
                    />
                  }
                  loading={linesData.loading}
                  sort={sort()}
                  onSort={onSort}
                  // A row click opens the line editor on that line
                  // (OMS-REG-DIST-06.24); on a read-only requisition it opens
                  // all-disabled (OMS-REG-DIST-06.35).
                  onRowClick={line => setEditorLine({ mode: 'edit', line })}
                  // Placeholder rows (OMS-REG-DIST-06.12): see
                  // CARD_TABLE_MODEL.md § rowAccent.
                  rowTint={line =>
                    isOpenPlaceholder(line) ? 'unfinished' : undefined
                  }
                  rowAccent={line =>
                    isOpenPlaceholder(line) ? 'unfinished' : undefined
                  }
                  cardTone={line =>
                    isOpenPlaceholder(line) ? 'info' : undefined
                  }
                  emptyMessage={
                    (lineFilter().itemCodeOrName?.like ?? '').trim()
                      ? t('error.no-items-filter-on')
                      : t('error.no-requisition-items')
                  }
                  // The empty line table offers the single-item add inline
                  // (OMS-REG-DIST-06.15) — withheld when a line can't be added
                  // (read-only, program, or transfer-linked).
                  empty={
                    canAdd() ? (
                      <Button
                        variant="ghost"
                        shortcut={ALT_N}
                        disabled={!!editReason()}
                        disabledReason={editReason()}
                        data-testid="add-item-button"
                        onClick={() => setEditorLine({ mode: 'add' })}
                      >
                        {t('button.add-item')}
                      </Button>
                    ) : undefined
                  }
                  config={tableConfig.config()}
                  setConfig={tableConfig.setConfig}
                  // Save as default, as on the list (#1118):
                  // offered on the central server only, and
                  // there disabled with the reason without
                  // the central-data permission.
                  onSaveGlobalDefault={
                    tableConfig.offerGlobalDefault()
                      ? tableConfig.saveGlobalTableConfig
                      : undefined
                  }
                  saveGlobalDefaultReason={tableConfig.globalDefaultReason()}
                  // Leading-checkbox row selection for the bulk line delete
                  // (spec S2 § line table): checkbox-only — the row click
                  // stays bound to the editor. Always offered, on every
                  // standing state: a blocked delete explains on click
                  // (OMS-REG-DIST-06.37) rather than withholding the
                  // affordance.
                  enableSelection
                  selectedIds={selectedIds()}
                  onSelectionChange={setSelectedIds}
                />
              </TabPanel>
              <TabPanel value="documents">
                <RequisitionDocumentsTab
                  node={node()}
                  onChanged={() => void refetch()}
                />
              </TabPanel>
              <TabPanel value="log">
                {/* The shared activity-log surface; oldest first per
                    OMS-REG-DIST-06.42 (spec S2 § Log tab). */}
                <ActivityLogPanel
                  storeId={params.storeId}
                  recordId={node().id}
                  order="oldest-first"
                />
              </TabPanel>
              <Show when={showIndicators()}>
                <TabPanel value="indicators">
                  {/* The shared indicators surface — no customer breakdown on
                      the response side, on any store configuration (rules ›
                      indicator values, OMS-REG-DIST-06.44). */}
                  <ProgramIndicatorsTab
                    storeId={params.storeId}
                    nodes={indicatorNodes()}
                    editable={canChange()}
                    showCustomerBreakdown={false}
                    onSaved={onIndicatorSaved}
                  />
                </TabPanel>
              </Show>

              {/* The line editor (S4): add mode from the Add action / empty
                state, edit mode from a row click. */}
              <RequisitionLineEditModal
                open={!!editorLine()}
                onClose={() => setEditorLine(undefined)}
                storeId={params.storeId}
                requisitionId={node().id}
                editable={canChange()}
                canAdd={canAdd()}
                transferred={!!node().linkedRequisition}
                showExtended={showExtended()}
                showApproved={showApprovedFigure()}
                finalised={node().status === 'FINALISED'}
                showDoses={showDoses()}
                showExcess={showExcess()}
                initialLine={editorInitialLine()}
                nextLine={resolveNextLine}
                findLineForItem={findLineForItem}
                onCommitted={() => {
                  // A line edit may have supplied a missing reason — drop the
                  // header save's stale flags, then re-read the line list
                  // (rules › drafts: the list is re-read, never patched).
                  setReasonFlaggedIds(new Set<string>());
                  refetchAfterLineChange();
                }}
              />

              {/* Add from master list (S2 § page actions): the shared picker,
                then an are-you-sure confirmation — only on OK are the lines
                added (OMS-FUN-DIS-03.19) — then the bulk add. */}
              <MasterListPickerModal
                open={masterListPickerOpen()}
                onClose={() => setMasterListPickerOpen(false)}
                storeId={params.storeId}
                onSelect={list => {
                  setMasterListPickerOpen(false);
                  setPendingMasterList(list);
                }}
              />
              <Show when={pendingMasterList()}>
                <ConfirmDialog
                  open
                  title={t('heading.are-you-sure')}
                  message={t('messages.confirm-add-from-master-list')}
                  onConfirm={() => void confirmAddFromMasterList()}
                  onClose={() => setPendingMasterList(undefined)}
                />
              </Show>
              {/* A rejection's fixed copy (OMS-FUN-DIS-03.21): not-found under
                its own message, anything else under the generic cannot-add
                copy. */}
              <Show when={masterListError()}>
                {message => (
                  <ConfirmDialog
                    open
                    title={t('error.something-wrong')}
                    message={message()}
                    onConfirm={() => setMasterListError(undefined)}
                    onClose={() => setMasterListError(undefined)}
                  />
                )}
              </Show>
            </Page>
          </Tabs>
        )}
      </Show>
    </Suspense>
  );
};

export default RequisitionDetailView;
