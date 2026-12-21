import {
  createMemo,
  createResource,
  createSignal,
  Show,
  Suspense,
} from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams, useSearchParams } from '@solidjs/router';
import { graphqlFetch } from '../../../api/graphql';
import { gated, notFound } from '../../../api/gated';
import { t } from '../../../intl';
import { Page } from '../../../ui/layout/Page/Page';
import { Header } from '../../../ui/layout/Header/Header';
import { Breadcrumb } from '../../../ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '../../../ui/layout/Header/HeaderButtons';
import { HeaderToolbar } from '../../../ui/layout/Header/HeaderToolbar';
import { ContentFooter } from '../../../ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '../../../ui/layout/ContentFooter/ContentFooterActions';
import {
  Tabs,
  TabList,
  TabPanel,
  type TabDef,
} from '../../../ui/elements/tabs/Tabs';
import { Button } from '../../../ui/elements/buttons/Button';
import {
  SplitButton,
  type SplitButtonOption,
} from '../../../ui/elements/buttons/SplitButton';
import { Alert } from '../../../ui/elements/feedback/Alert';
import { Comment } from '../../../ui/elements/feedback/Comment';
import { Spinner } from '../../../ui/elements/feedback/Spinner';
import { CloseIcon, PlusCircleIcon, SidebarIcon } from '../../../ui/icons';
import { NotFoundNotice } from '../../../ui/elements/feedback/NotFoundNotice';
import {
  DataTable,
  type Column,
  type SortState,
} from '../../../ui/elements/table/DataTable';
import {
  CommentHeader,
  formatCurrencyCell,
  getCellDefinition,
  getNumberCell,
  getTextCell,
} from '../../../ui/elements/table/tableHelpers';
import {
  Pagination,
  type PaginationProps,
} from '../../../ui/elements/table/Pagination';
import { remToPx } from '../../../ui/utils/rem';
import { createTableConfig } from '../../../api/createTableConfig';
import { useUrlQueryState } from '../../../list/urlQueryState';
import {
  DEFAULT_PAGE_SIZE,
  initialPageSize,
  rememberPageSize,
} from '../../../list/pageSize';
import { clampPageOffset, settledTotal } from '@/list/clampPageOffset';
import { pagedNext, rowAfter } from '@/list/pagedNext';
import { createDebouncedEdit } from '../../../domain/debouncedEdit';
import {
  CustomFieldsEditTab,
  CustomFieldsToolbar,
} from '../../../domain/customFields';
import {
  fetchLocationsWithVolume,
  type LocationWithVolume,
} from '../../../domain/location';
import {
  hasPermission,
  inboundShipmentPreferences,
} from '../../../store/storeContext';
import {
  InboundShipment,
  InboundShipmentLines,
  type InboundInfoFragment,
  type InboundLineFragment,
  type InboundShipmentLinesVariables,
} from './inboundShipmentDetail.generated';
import type { UpdateInboundShipmentVariables } from './inboundShipmentDetail.generated';
import {
  isPlaceholderLine,
  updateInboundShipment,
  type InboundLineErrors,
} from './inboundShipmentUpdate';
import {
  inboundAuthoriseReason,
  inboundEditReason,
  inboundVerifyReason,
  isExternalScope,
  scopeFromParam,
} from '../inboundShipmentScope';
import type { InboundEditFields } from './inboundShipmentEdit';
import { InboundShipmentDetailToolbar } from './InboundShipmentDetailToolbar';
import { InboundShipmentSidePanel } from './InboundShipmentSidePanel';
import { createSidePanelOpen } from '../../../ui/layout/SidePanel/createSidePanelOpen';
import { createAddAction } from '../../../ui/utils/keyActions';
import { ALT_M, ALT_N } from '../../../ui/utils/shortcuts';
import { InboundShipmentStatusFooter } from './InboundShipmentStatusFooter';
import {
  canChangeStatus,
  hasSourceLink,
  isDeletable,
  isEditable,
  actionsLocked,
  kindBannerKeys,
  supplierIsStore,
} from './inboundShipmentStatus';
import { packDifference } from './inboundShipmentLine';
import { SupplierKindIcon } from '../SupplierKindIcon';
import { ActivityLogPanel } from '../../../domain/activityLog';
import { ExportPrintButton } from '@/domain/reports';
import { InboundDocumentsPanel } from './tabs/InboundDocumentsPanel';
import { InboundCostsPanel } from './tabs/InboundCostsPanel';
import { InboundFinancialPanel } from './tabs/InboundFinancialPanel';
import { InboundDeliveryPanel } from './tabs/InboundDeliveryPanel';
import { InboundServiceChargesPanel } from './tabs/InboundServiceChargesPanel';
import {
  ServiceItems,
  type ServiceChargesEditor,
} from '../../../domain/invoice';
import { InboundShipmentLineEditModal } from './edit-modal/InboundShipmentLineEditModal';
import { CaptureWindow } from './scan/CaptureWindow';
import { createCaptureWindow } from './scan/createCaptureWindow';
import {
  createScanControl,
  ScanButton,
  ScanStatus,
  shownScanNotice,
  type ScanNoticeShown,
} from '@/domain/barcode';
import { Toolbar } from '@/ui/layout/Header/Toolbar';
import { showsInternalOrderContext } from './internalOrderContext';
import { AddFromMasterListModal } from './modals/AddFromMasterListModal';
import { AddFromInternalOrderModal } from './modals/AddFromInternalOrderModal';
import {
  DeleteLinesAction,
  ZeroLineQuantityAction,
  ChangeLocationAction,
  AuthoriseLinesAction,
  ChangeCampaignProgramAction,
} from './actions';
// "Return selected lines" → the supplier-return from-shipment create flow. The
// entry point is owned here (inbound detail); the flow is the returns
// vertical's (mirrors outbound-shipments → customer-returns).
import { ReturnFromInboundAction } from '../../supplier-returns/detail/edit-modal/ReturnFromInboundAction';

// The inbound-shipment detail view (spec S3). Mirrors the stocktake detail
// reference: TWO resources — `info` (header/footer/side-panel, a single node,
// spliced in place on a header save) and `lines` (one server-paginated page of
// the shipment's stock lines, refetched on any line change). A Verified
// shipment is read-only (the global edit gate); on-hold blocks only status
// changes.

type Line = InboundLineFragment;
type SortKey = NonNullable<
  InboundShipmentLinesVariables['sort']
>[number]['key'];

type DetailUrlState = {
  sort: NonNullable<InboundShipmentLinesVariables['sort']>;
  offset: number;
  first: number;
};
// The columns spec S3's line table marks "hidden by default (narrow)" — keyed
// by column ID (not accessor key). The compact band starts from this whole set;
// the base band hides the four a desktop still keeps out of the way.
const NARROW_HIDDEN: Record<string, boolean> = {
  comment: false,
  vvmStatus: false,
  location: false,
  unitName: false,
  dosesPerUnit: false,
  shippedNumberOfPacks: false,
  difference: false,
  unitsReceived: false,
  requested: false,
  supplierComment: false,
  doses: false,
  costPricePerPack: false,
  sellPricePerPack: false,
  total: false,
  donor: false,
  manufacturer: false,
  manufactureDate: false,
  program: false,
  activity: false,
};

const DEFAULT_URL_STATE: DetailUrlState = {
  sort: [{ key: 'itemName', desc: false }],
  offset: 0,
  first: DEFAULT_PAGE_SIZE,
};

const InboundShipmentDetailView: Component = () => {
  const params = useParams<{ storeId: string; invoiceId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<DetailUrlState>({
    ...DEFAULT_URL_STATE,
    first: initialPageSize(),
  });
  // The shipment's permission scope, carried by the route (inboundShipmentHref)
  // because the id alone can't reveal it. It selects `type` on the read below,
  // gates the mutate permission, and picks the plain-vs-`...External` mutation
  // twins — the whole screen's scope, known before the node arrives. The node
  // that comes back can only agree with it: the server filters on exactly this
  // (purchaseOrderId IS NULL / IS NOT NULL), so a mismatched URL yields no node
  // at all rather than a screen crossed between the two scopes.
  const [searchParams] = useSearchParams<{ type?: string }>();
  const scope = () => scopeFromParam(searchParams.type);

  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  // Details-panel open state: responsive default (open on very wide viewports —
  // ≥1536px — closed otherwise), with the user's explicit open/close choice
  // persisted across reloads (spec ui-standards/layout.md → page regions).
  // Shared helper so this inherits the reference-vertical behaviour rather than
  // a bare createSignal. The header's More button opens it; the panel's own
  // close button closes it — both go through setSidePanelOpen, so both count as
  // an explicit choice.
  const [sidePanelOpen, setSidePanelOpen] = createSidePanelOpen();
  const [lineErrors, setLineErrors] = createSignal<InboundLineErrors>(
    new Map()
  );
  const [activeTab, setActiveTab] = createSignal('details');
  const [serviceEditor, setServiceEditor] =
    createSignal<ServiceChargesEditor>();
  // Whether the store has a service item — read once the Service charges tab
  // is first opened, never suspending (it arrives under the open screen).
  const serviceTabOpened = createMemo(
    prev => prev || activeTab() === 'service-charges',
    false
  );
  const [serviceItems] = createResource(
    () => (serviceTabOpened() ? params.storeId : undefined),
    async storeId => {
      const result = await graphqlFetch(ServiceItems, { storeId });
      return result.kind === 'success' ? result.data.items.nodes : undefined;
    }
  );
  const serviceConfigured = () => {
    const items = gated(serviceItems);
    return items ? items.length > 0 : undefined;
  };

  // The line table's pager. It lives in the screen's bottom bar — the status
  // footer, or the selection footer while rows are ticked — rather than in a
  // band of its own under the table (spec/ui-standards § tables → pagination):
  // that bar is present at every line count, so hosting the pager there costs
  // no extra row, and `conditional` means it renders nothing at all until the
  // lines outrun one page, leaving the bar as it was and the height to the
  // rows.
  const linePagination = (): PaginationProps => ({
    offset: query().offset,
    pageSize: query().first,
    total: totalCount(),
    onOffsetChange: offset => setQuery({ ...query(), offset }),
    onPageSizeChange: first => {
      // The remembered page size (D106) — it rode the DataTable's own
      // pagination prop, which this accessor replaced when the pager moved
      // into the status footer, so it has to travel with the handler.
      rememberPageSize(first);
      setQuery({ ...query(), first, offset: 0 });
    },
  });
  // The line-edit modal open state: { itemId, lineId } to edit an item's
  // batches (lineId = the clicked batch, focused on open), {} to add a new
  // item, undefined = closed. Fixed for the whole "OK & next" walk — the modal
  // advances between items imperatively, so this never changes mid-walk (no
  // remount); it only clears on close.
  const [editState, setEditState] = createSignal<{
    itemId?: string;
    lineId?: string;
  }>();
  const [masterListOpen, setMasterListOpen] = createSignal(false);
  const [internalOrderOpen, setInternalOrderOpen] = createSignal(false);

  const prefs = () => inboundShipmentPreferences();

  const tableConfig = createTableConfig({
    tableId: 'inbound-shipment-detail',
    defaultConfig: {
      // Code is pinned inline-start (spec S3 line table col 2) so the row stays
      // identifiable as the wide column set scrolls.
      compact: {
        viewMode: 'card',
        columnPinning: { left: ['itemCode'] },
        columnVisibility: NARROW_HIDDEN,
      },
      base: {
        columnPinning: { left: ['itemCode'] },
        columnVisibility: {
          manufactureDate: false,
          manufacturer: false,
          comment: false,
          sellPricePerPack: false,
        },
      },
    },
  });

  // Header/side-panel/footer node. `type` is the permission scope selector and
  // must match the shipment's own scope — which the URL carries, put there by
  // whatever surfaced this shipment (see inboundShipmentHref). The `type` also
  // filters, so another invoice kind's id, another store's shipment, or a bad
  // id all come back as a NodeError (RecordNotFound) and resolve to null — the
  // not-found deep-link alert renders below (#1746); a failed read resolves
  // undefined and keeps the spinner, under the global error modal. That
  // NodeError is deliberately NOT routed to the global unexpected-error modal
  // (no mapSuccessToError): it would offer a useless reload of the same bad id
  // and shadow the local notice — the same call the outbound and return details
  // make.
  const [data, { mutate, refetch: refetchInfo }] = createResource(
    () => ({ storeId: params.storeId, id: params.invoiceId, type: scope() }),
    async variables => {
      const result = await graphqlFetch(InboundShipment, variables);
      if (result.kind !== 'success') return undefined;
      return result.data.invoice.__typename === 'InvoiceNode'
        ? result.data.invoice
        : null;
    }
  );
  // Header/side-panel/footer node — read NON-SUSPENDING (kdd/solid-reactivity-
  // pitfalls › No remounts on interaction). A line save refetches this node
  // (its stock/service charge totals change), and the line editor stays open
  // across an "OK & next" walk: a direct `data()` read would suspend the page
  // <Suspense> on that refetch, detaching the open native <dialog> (backdrop
  // gone, focus lost). gated keeps the previous node on screen
  // while it refreshes. Initial load (no live state) is handled by the <Show>
  // fallback below, not by suspending.
  const info = (): InboundInfoFragment | undefined => gated(data) ?? undefined;

  // One server-paginated page of the shipment's stock lines (invoiceId + type
  // forced; user filter/sort/page from the URL). Keyed on serialised variables
  // so identical content doesn't refetch. Both STOCK_IN and UNALLOCATED_STOCK
  // are pulled: a line REJECTED during authorisation flips server-side from
  // STOCK_IN to UNALLOCATED_STOCK, and it must stay on the table so its "Auth
  // status" column reads Rejected and the row-selection Approve/Reject/Pending
  // actions can un-reject it (spec ui-surface col 16 / OMS-FUN-ISE-001.10).
  // SERVICE lines stay out — they belong to the service-charge modal, not this
  // table.
  const linesVariables = createMemo<InboundShipmentLinesVariables>(() => ({
    storeId: params.storeId,
    filter: {
      invoiceId: { equalTo: params.invoiceId },
      type: { equalAny: ['STOCK_IN', 'UNALLOCATED_STOCK'] },
    },
    sort: query().sort,
    page: { first: query().first, offset: query().offset },
  }));
  const [linesData, { refetch: refetchLines }] = createResource(
    () => JSON.stringify(linesVariables()),
    async serialised => {
      const result = await graphqlFetch(
        InboundShipmentLines,
        JSON.parse(serialised) as InboundShipmentLinesVariables
      );
      if (result.kind !== 'success') return undefined;
      return result.data.invoiceLines.__typename === 'InvoiceLineConnector'
        ? result.data.invoiceLines
        : undefined;
    }
  );
  // Lines page read NON-SUSPENDING too (same rule): a line save / bulk action /
  // "OK & next" page-advance refetches this while the editor is open — gated
  // keeps the current page visible instead of suspending.
  const rows = (): Line[] => gated(linesData)?.nodes ?? [];
  const totalCount = () => gated(linesData)?.totalCount ?? 0;
  // Whether the shipment holds any STOCK-BEARING line — this query already
  // filters to STOCK_IN / UNALLOCATED_STOCK, so service lines (which never
  // create stock) are correctly excluded. Feeds the side panel's delete
  // confirmation: an empty shipment has no stock to warn about.
  const hasLines = () => totalCount() > 0;

  // A bulk delete of the last page's rows leaves the offset past the new end
  // (src/list/clampPageOffset.ts, issue #1117).
  clampPageOffset({
    total: () => settledTotal(linesData, page => page.totalCount),
    offset: () => query().offset,
    pageSize: () => query().first,
    setOffset: offset => setQuery({ ...query(), offset }),
  });

  // Total volume of the selected lines (volumePerPack × packs received) — feeds
  // the change-location picker's "Available" filter so it keeps only locations
  // with room for the whole move.
  const selectedVolume = (): number => {
    const ids = new Set(selectedIds());
    return rows()
      .filter(r => ids.has(r.id))
      .reduce((total, r) => total + r.volumePerPack * r.numberOfPacks, 0);
  };

  // The items of the selected lines — the bulk program picker's narrowing, so
  // it offers what those items are in rather than every program in the store
  // (the line editor's rule, applied to a selection). Distinct ids; the fetch
  // dedupes too, but the count is what the dialog's message counts.
  // Read from the loaded page, as selectedVolume is — a selection carried
  // across a page change contributes only the items still on screen.
  const selectedItemIds = (): string[] => {
    const ids = new Set(selectedIds());
    return [
      ...new Set(
        rows()
          .filter(r => ids.has(r.id))
          .map(r => r.itemId)
      ),
    ];
  };

  // Volume-aware: inbound places received stock at a location, so the picker
  // shows each location's % used and offers the All / Empty / Available filter
  // (same picker as stocktakes). A plain (non-cached) read, so the figures are
  // fresh whenever it runs — see fetchLocationsWithVolume.
  //
  // Fetched ON DEMAND, then held for the visit (kdd/state-management → data
  // needed only sometimes). Unlike the stocktake detail — whose toolbar
  // location FILTER reads this list, so it must be there on arrival — inbound's
  // only consumers are the bulk change-location modal and the line editor, so
  // nothing is fetched until one of the two gestures that reach them: ticking a
  // line's checkbox (which is what raises the bulk action bar) or clicking a
  // line (which opens the editor). The shipment's first paint pays for no
  // locations+stock query it may never need.
  //
  // The latch never lowers, so that is ONE fetch per visit rather than one per
  // interaction — a dropped gate would discard the list every time the
  // selection cleared. Freshness comes from refetching where it actually
  // changes: volumeUsed is server-computed and moves as stock lands, so
  // onLinesChanged re-reads it, exactly as the stocktake detail does after
  // every line save.
  const locationsNeeded = createMemo(
    prev => prev || editState() != null || selectedIds().length > 0,
    false
  );
  const [locationsData, { refetch: refetchLocations }] = createResource(
    () => (locationsNeeded() ? params.storeId : undefined),
    fetchLocationsWithVolume
  );
  // Non-suspending read (kdd/solid-reactivity-pitfalls → No remounts on
  // interaction). This resource now FIRST fetches during an interaction, under
  // the already-open screen's Suspense boundary — a suspend there would detach
  // the very <dialog> that triggered it. The picker renders empty while it's
  // in flight.
  const locations = (): LocationWithVolume[] => gated(locationsData) ?? [];

  const current = () => info();
  // The two standing conditions that refuse EVERY write, a status advance
  // included — the server checks both before it reads the request. Mirrored so
  // a control the server would refuse reads as disabled, rather than taking the
  // edit and discarding it in silence (rules → editability).
  //
  // The permission half also gives its reason (ui-standards/validation §
  // permission gating): a control closed only by it stays shown, disabled with
  // `editReason()` beside it, where the store and status locks hide it.
  // A user who edits only the other kind of shipment is told which kind
  // this is (inboundEditReason).
  const editReason = () => inboundEditReason(scope());
  // Verified, and passing or rejecting a line, each take a permission of
  // their own beyond the edit one (rules → permissions).
  const verifyReason = () => inboundVerifyReason(scope());
  const authoriseReason = () => editReason() ?? inboundAuthoriseReason();
  // A copy is a new plain-scope shipment, whatever this one's scope.
  const copyReason = () => inboundEditReason('INBOUND_SHIPMENT');
  const storeBlocked = () => {
    const node = current();
    if (!node) return true;
    return node.otherParty.store?.isDisabled ?? false;
  };
  const writeBlocked = () => storeBlocked() || editReason() !== undefined;
  const isExternal = () => isExternalScope(scope());
  // Edit surfaces add the status rule: read-only at Picked, Shipped, Verified.
  const isDisabled = () =>
    writeBlocked() || !isEditable(current()?.status ?? '');
  // The add actions are hidden by the store and status locks only.
  const addHidden = () =>
    storeBlocked() || !isEditable(current()?.status ?? '');
  // Disables Delete at the statuses the server refuses.
  const deleteDisabled = () =>
    writeBlocked() ||
    !isDeletable(
      current()?.status ?? '',
      current()?.otherParty.store?.id === params.storeId
    );
  // The line-selection actions close earlier on a PO-linked shipment — at
  // Received (issue #873); its lines still open, and items are still added.
  const bulkLocked = () =>
    isDisabled() || actionsLocked(current()?.status ?? '', isExternal());
  // The status footer keeps its own, looser status rule — an advance has to
  // stay reachable at Shipped, which the edit gate closes.
  const statusLocked = () =>
    storeBlocked() || !canChangeStatus(current()?.status ?? '');
  // Whether the shipment carries a source link — see hasSourceLink's own
  // comment for the rule and why the PO half comes from the scope.
  const sourceLinked = () =>
    hasSourceLink(isExternal(), current()?.linkedShipment);
  const foreignCurrency = () => {
    const node = current();
    const currency = node?.currency;
    return node && currency && !currency.isHomeCurrency
      ? { code: currency.code, rate: node.currencyRate }
      : undefined;
  };
  // The rule, and why a PO-linked shipment is excluded, lives in
  // ./internalOrderContext.
  const showsOrderContext = () =>
    showsInternalOrderContext(!!current()?.requisition, isExternal());

  const refetchAll = () => {
    void refetchInfo();
    void refetchLines();
  };

  // Header field save → updateInboundShipment (twin by isExternal) → splice.
  // Returns the server's inline verdict so a field that can legitimately be
  // rejected while enabled (the received date — backdating window/direction,
  // spec S7, OMS-REG-REPL-02.29–.32) can show it; buffered fire-and-forget
  // callers ignore it.
  const saveField = async (
    patch: Partial<Omit<UpdateInboundShipmentVariables['input'], 'id'>>
  ): Promise<{ ok: boolean; message?: string }> => {
    const node = current();
    if (!node) return { ok: false };
    const result = await updateInboundShipment(params.storeId, isExternal(), {
      id: node.id,
      ...patch,
    });
    if (result.kind === 'saved') {
      mutate(prev => (prev ? { ...prev, ...result.node } : prev));
      // A tax/currency/charge change cascades to line costs — refetch the page.
      void refetchLines();
      return { ok: true };
    }
    // 'error' → server's inline verdict; 'failed' → already surfaced globally.
    return result.kind === 'error'
      ? { ok: false, message: result.message }
      : { ok: false };
  };

  const edit = createDebouncedEdit<InboundEditFields>({
    id: () => current()?.id ?? '',
    initial: () => ({
      theirReference: current()?.theirReference ?? '',
      comment: current()?.comment ?? '',
    }),
    save: patch => void saveField(patch),
  });

  const setHold = (hold: boolean) => void saveField({ onHold: hold });
  const onAdvanced = (saved: InboundInfoFragment) => {
    mutate(prev => (prev ? { ...prev, ...saved } : prev));
    void refetchLines();
  };
  // The side panel's modal saves — currency (cascades the rate to line costs)
  // and default donor (may apply to lines) — change the lines too, so refetch
  // them as saveField does; splicing the node alone left the Financial tab on
  // the old rate until a reload.
  const onNodeSaved = (saved: InboundInfoFragment) => {
    mutate(prev => (prev ? { ...prev, ...saved } : prev));
    void refetchLines();
  };

  const onDeleted = () =>
    navigate(`/${params.storeId}/replenishment/inbound-shipment`, {
      replace: true,
    });

  const onLinesChanged = () => {
    setSelectedIds([]);
    setLineErrors(new Map());
    refetchAll();
    // A line save or bulk action can place stock at a location (or move it), so
    // the pickers' % used / fullness filter must re-read — the stocktake
    // detail's refetchAfterSave, in the shape this view already has. A no-op
    // until something has armed the latch above.
    void refetchLocations();
  };
  const stampErrors = (errors: InboundLineErrors) =>
    setLineErrors(new Map(errors));

  const currentSort = (): SortState<SortKey> | undefined => {
    const s = query().sort[0];
    return s ? { key: s.key, desc: s.desc ?? false } : undefined;
  };
  const onSort = (key: SortKey, desc: boolean) =>
    setQuery({ ...query(), sort: [{ key, desc }], offset: 0 });

  const openRow = (line: Line) =>
    setEditState({ itemId: line.itemId, lineId: line.id });
  const openAdd = () => setEditState({});

  // Alt+N — this screen's add action (spec/keyboard KB-R2,
  // OMS-REG-KBD-01.14/.15). Declared by the SCREEN, once, because two controls
  // trigger it: the header SplitButton and the ghost button in the table's
  // empty slot. Each carries `shortcut={ALT_N}` for its badge; neither owns the
  // action — which is exactly the case a control-owned declaration could not
  // express (kdd/keyboard-layer decision 3).
  //
  // `run` is the plain add, the split button's default option, NOT its
  // menu-selected value: the binding means "add an item", and the master-list
  // and internal-order routes have their own gates. `isDisabled()` reads the
  // `.state`-gated `info()`, so this predicate never suspends the palette.
  createAddAction({
    name: 'button.add-item',
    run: openAdd,
    disabled: () => !current() || addHidden(),
    disabledReason: editReason,
  });

  // Receiving by scanning (spec/barcode-scanning rules § Receiving by
  // scanning; ui-surface S2): a scan opens the capture window, and each scan
  // after that saves what it holds and loads the next box. A hardware scanner
  // listens from arrival while the shipment is editable; a camera scans per
  // press (R1).
  const [scanNotice, setScanNotice] = createSignal<ScanNoticeShown>();
  const capture = createCaptureWindow({
    storeId: () => params.storeId,
    invoiceId: () => current()?.id ?? params.invoiceId,
    isExternal,
    // The same source-link rule the line editor's cost field follows.
    costLocked: () => isExternal() || !!current()?.linkedShipment,
    blocked: () =>
      editState() != null || masterListOpen() || internalOrderOpen(),
    onSaved: onLinesChanged,
    onNotice: setScanNotice,
  });
  const scan = createScanControl({
    owner: 'inbound-shipment',
    disabled: () => !current() || isDisabled(),
    onScan: read => {
      setScanNotice(undefined);
      void capture.receive(read);
    },
  });
  const scanNoticeShown = shownScanNotice(scan, scanNotice);

  // "OK & next" (update mode): the next distinct item for the editor to
  // advance to. Owned by the PARENT because the line table is server-paginated
  // — the next item may be on a later page, and finding it pages the visible
  // table forward (src/list/pagedNext). `covered` is every item stepped
  // through this walk, so an item spanning several batch rows is never offered
  // twice, across pages too. Undefined once the list is exhausted (→ the modal
  // drops into add mode). Mirrors the stocktake reference
  // (kdd/stocktake-line-editing).
  const nextItem = (
    currentId: string,
    covered: Set<string>
  ): Promise<string | undefined> =>
    pagedNext<Line, string>({
      rows,
      page: () => query(),
      totalCount,
      setOffset: offset => setQuery({ ...query(), offset }),
      fetchPage: async (offset, first) => {
        const result = await graphqlFetch(InboundShipmentLines, {
          storeId: params.storeId,
          filter: {
            invoiceId: { equalTo: params.invoiceId },
            type: { equalAny: ['STOCK_IN', 'UNALLOCATED_STOCK'] },
          },
          sort: query().sort,
          page: { first, offset },
        });
        return result.kind === 'success' &&
          result.data.invoiceLines.__typename === 'InvoiceLineConnector'
          ? result.data.invoiceLines.nodes
          : undefined;
      },
      pick: (pageRows, fromStart) =>
        rowAfter(pageRows, fromStart, l => l.itemId, currentId, covered)
          ?.itemId,
    });

  const reportSort = () => {
    const s = query().sort[0];
    return s ? { key: s.key, desc: s.desc ?? false } : undefined;
  };

  // Financial / Costs / Delivery are PO-linked-only tabs (spec S3 tabs).
  const tabs = (): TabDef[] => [
    { value: 'details', label: t('label.details') },
    ...(isExternal()
      ? [
          { value: 'financial', label: t('label.financial') },
          { value: 'costs', label: t('label.costs') },
          { value: 'delivery', label: t('label.delivery') },
        ]
      : []),
    { value: 'service-charges', label: t('label.service-charges') },
    { value: 'documents', label: t('label.documents') },
    { value: 'custom-fields', label: t('label.custom-fields') },
    { value: 'log', label: t('label.log') },
  ];

  // The trail's leading glyph is the Replenishment section's, supplied by the
  // shell for every page. The KIND icon (truck / house) is the RECORD's, so it
  // rides the number crumb — before the number, as the current app shows it
  // (spec S3 § breadcrumb).
  const crumbs = (node: InboundInfoFragment) => [
    {
      label: t('inbound-shipment'),
      to: `/${params.storeId}/replenishment/inbound-shipment`,
    },
    {
      label: String(node.invoiceNumber),
      icon: <SupplierKindIcon isStore={supplierIsStore(node)} />,
    },
  ];

  // Add-item split button options — master list & internal order gated (spec
  // OMS-REG-ISH-01.10 / OMS-REG-ISH-01.11).
  const addOptions = () => {
    const node = current();
    const opts: SplitButtonOption[] = [
      { value: 'item', label: t('button.add-item') },
    ];
    // Add from master list — only while New and not PO-linked (spec
    // OMS-REG-ISH-01.10). Disabled-with-reason rather than hidden (M5 /
    // ui-surface cross-cutting).
    const masterListReason = !node
      ? undefined
      : isExternal()
        ? t('messages.master-list-not-on-po')
        : node.status !== 'NEW'
          ? t('messages.master-list-only-when-new')
          : undefined;
    opts.push({
      value: 'masterList',
      label: t('label.add-from-master-list'),
      disabled: !!masterListReason,
      disabledReason: masterListReason,
    });
    // Add-from-internal-order — store allows the manual link, the shipment is
    // still editable, and it carries a MANUALLY linked internal order (spec
    // OMS-REG-ISH-01.11 / OMS-REG-ISH-01.8/.9). The distinguishing signal is
    // linkedShipment: an INCOMING transfer has one (it arrives pre-populated,
    // so there is no order-line pull to offer), a manual link has a requisition
    // without one. That is the same signal sourceLinkOf() keys on, so a !==
    // 'transfer' test would read equivalently here — linkedShipment is named
    // directly because this gate is about the pre-populated lines, not about
    // the status flow. Offered only when the store enables manual IO linking (a
    // preference gate → offer-shaping, omitted otherwise). When offered,
    // disable-with-reason for the per-shipment state (M5): needs a manually
    // linked internal order and an editable shipment. Without the edit
    // permission the whole Add item button is disabled, so this menu can't open.
    if (prefs().manuallyLinkInternalOrderToInboundShipment) {
      const ioReason = !node
        ? undefined
        : !node.requisition
          ? t('messages.internal-order-add-needs-order')
          : node.linkedShipment
            ? t('messages.internal-order-add-not-on-transfer')
            : isDisabled()
              ? t('error.inbound-shipment-not-editable')
              : undefined;
      opts.push({
        value: 'internalOrder',
        label: t('label.add-from-internal-order'),
        disabled: !!ioReason,
        disabledReason: ioReason,
      });
    }
    return opts;
  };
  const onAddAction = (value: string) => {
    if (value === 'masterList') setMasterListOpen(true);
    else if (value === 'internalOrder') setInternalOrderOpen(true);
    else openAdd();
  };

  const columns = (): Column<Line, SortKey>[] => {
    const isManual = !isExternal();
    return [
      // Comment first, hidden by default (spec S3 line table col 1) — the
      // line's note, in the shared comment cell (icon + popover). Explicit
      // `id: 'comment'`, NOT the `note` accessor key: the id is what the
      // column-visibility defaults and `cell-<columnId>` testids speak, and
      // this column is "Comment" everywhere else (the list's own comment
      // column, and the getCellDefinition preset key).
      {
        c: { accessor: line => line.note, id: 'comment' },
        header: () => <CommentHeader />,
        ...getCellDefinition('comment'),
      },
      {
        c: { accessor: line => line.itemCode, id: 'itemCode' },
        sortKey: 'itemCode',
        header: () => t('label.code'),
        ...getCellDefinition('itemCode'),
      },
      {
        c: { key: 'itemName' },
        sortKey: 'itemName',
        header: () => t('label.name'),
        ...getCellDefinition('itemName', {
          headerPosition: 'primary',
          wrapLines: 2,
        }),
        footer: () => t('label.total'),
      },
      // PO line number — PO-linked shipments only.
      ...(isExternal()
        ? [
            {
              c: {
                accessor: line => line.purchaseOrderLine?.lineNumber ?? '',
                id: 'poLine',
              },
              header: () => t('label.po-line-number'),
              // No CELL_DEF key; "PO line number" is the binding constraint.
              ...getNumberCell(),
              size: remToPx(8),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      {
        c: { key: 'batch' },
        sortKey: 'batch',
        header: () => t('label.batch'),
        ...getCellDefinition('batch'),
      },
      {
        c: { key: 'expiryDate' },
        sortKey: 'expiryDate',
        header: () => t('label.expiry'),
        ...getCellDefinition('expiryDate'),
      },
      // VVM status — gated by the store preference; shown for vaccine items
      // only, blank otherwise (VVM applies to vaccines, spec ui-surface
      // § line table).
      ...(prefs().manageVvmStatusForStock
        ? [
            {
              c: {
                accessor: line =>
                  line.item?.isVaccine
                    ? (line.vvmStatus?.description ?? '')
                    : '',
                id: 'vvmStatus',
              },
              header: () => t('label.vvm-status'),
              ...getCellDefinition('vvmStatus'),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      {
        c: { accessor: line => line.location?.code ?? '', id: 'location' },
        sortKey: 'locationName',
        header: () => t('label.location'),
        ...getCellDefinition('location'),
      },
      // Unit name (spec S1 line-table col 9 / L3).
      {
        c: { accessor: line => line.item?.unitName ?? '', id: 'unitName' },
        header: () => t('label.unit'),
        ...getCellDefinition('unitName'),
      },
      {
        c: { key: 'packSize' },
        sortKey: 'packSize',
        header: () => t('label.received-pack-size'),
        // Not `packSize` — that preset is sized for the header "Pack size".
        // See `receivedPackSize` in _globalColumnConfig for the measurement.
        ...getCellDefinition('receivedPackSize'),
      },
      // Doses per unit (H5) — vaccines-in-doses pref; the item's configured
      // doses, blank for a non-vaccine item.
      ...(prefs().manageVaccinesInDoses
        ? [
            {
              c: {
                accessor: line => {
                  const it = line.item;
                  return it?.isVaccine ? it.doses : '';
                },
                id: 'dosesPerUnit',
              },
              header: () => t('label.doses-per-unit'),
              ...getCellDefinition('dosesPerUnit'),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      {
        c: { key: 'numberOfPacks' },
        header: () => t('label.packs-received'),
        ...getCellDefinition('numberOfPacks', { headerPosition: 'badge' }),
      },
      // Packs shipped — what the supplier declared they sent. Sits between
      // Packs received and Difference so the subtraction reads left to right
      // in the order it is performed, and so the Difference is never shown
      // without the figure it is measured against (issue #562). Ungated and
      // hidden-by-default on a narrow table, exactly like Difference: the two
      // are a pair and must appear and disappear together.
      //
      // No `headerPosition: 'badge'`, unlike Packs received above: a card has
      // ONE badge slot (ui/docs/CARD_TABLE_MODEL.md), and the received count
      // is what belongs in it. This column pairs with Difference, so it rides
      // in the card BODY beside it rather than competing for the header.
      {
        c: { key: 'shippedNumberOfPacks' },
        header: () => t('label.shipped-number-of-packs'),
        ...getCellDefinition('shippedNumberOfPacks'),
      },
      // Difference (H6) — received packs minus supplier-shipped packs, so the
      // figure reads against Packs received beside it: POSITIVE means more
      // arrived than the supplier declared, negative means the delivery fell
      // short. Blank when nothing was recorded as shipped. The subtraction
      // itself lives in packDifference, shared with the line editor's cell so
      // the two surfaces cannot drift apart in sign.
      {
        c: {
          accessor: line =>
            packDifference(line.numberOfPacks, line.shippedNumberOfPacks) ?? '',
          id: 'difference',
        },
        header: () => t('label.difference'),
        ...getCellDefinition('difference'),
      },
      // Units received (H6) — received pack size × packs received. `isManual`
      // IS "not purchase-order-linked" here: the two inbound scopes split on
      // purchaseOrderId alone (inboundShipmentScope.ts).
      ...(isManual
        ? [
            {
              c: {
                accessor: line => line.packSize * line.numberOfPacks,
                id: 'unitsReceived',
              },
              // The generic word stands in for {{unit}}: one column spans items
              // of differing units.
              header: () =>
                t('label.units-received', { unit: t('label.units') }),
              // `unitQuantity` preset: the same 5rem two-word measurement as
              // "Packs received" beside it.
              ...getCellDefinition('unitQuantity'),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      // The discrepancy pair (spec S3 cols 15-16), gated as one on the
      // SHIPMENT's internal-order link so that within a table every row has
      // both or no row has either.
      //
      // Units requested (col 15) — the units requested for this line's ITEM,
      // so every batch of one item shows the same figure. Never summed: a
      // per-item figure repeated down an item's batches would total to a
      // multiple of itself.
      //
      // An item with no line on the order gets an EM DASH — the exception the
      // house blank-by-default rule allows (ui-standards/tables › empty
      // treatment). In a column of quantities sitting beside the receiver's own
      // typed figures, a blank reads as a figure that failed to load and a `0`
      // reads as a counted zero; neither says "never asked for". A genuine
      // requested ZERO is a real figure and still renders `0`, and the number
      // cell passes the dash straight through (it formats numbers only).
      ...(showsOrderContext()
        ? [
            {
              c: {
                accessor: line =>
                  line.requisitionLine?.requestedQuantity ?? '—',
                id: 'requested',
              },
              // Sorted server-side on the linked order line's figure, so a page
              // of lines orders against the WHOLE shipment, not the page
              // (InvoiceLineSortField::RequestedQuantity). A line whose item
              // has no order line has no figure and sorts last ascending — the
              // dash is a rendering, and never reaches the sort.
              sortKey: 'requestedQuantity',
              // The generic word stands in for {{unit}}, as in "Units
              // received" above.
              header: () =>
                t('label.units-requested', { unit: t('label.units') }),
              ...getCellDefinition('requestedQuantity'),
            } satisfies Column<Line, SortKey>,
            // Supplier comment (spec S3 col 16) — the supplying store's own
            // explanation of a difference, read-only at every status: nothing
            // on an inbound shipment writes it, the supplying side authors it.
            // It rides on the LINE, so every batch of an item repeats the one
            // text written for that item. Inside the SAME gate as Units
            // requested —
            // the two that read the discrepancy arrive and leave together. Not
            // sortable (rules § requested quantity and supplier comment).
            {
              c: {
                accessor: line => line.transferComment,
                id: 'supplierComment',
              },
              // The WORDS, where every other comment column takes the bare
              // glyph (CommentHeader): column 1 is already a comment column,
              // and two identical icons over icon cells are indistinguishable —
              // a hover title is no way to tell a reader which is which. The
              // cells stay iconic, so only the header pays for the name.
              header: () => t('label.supplier-comment'),
              // The header is the binding constraint, not the cell: the
              // comment preset is 3.5rem, sized for a glyph over a glyph. 5rem
              // gives the wrapped "Supplier / comment" a text box wider than
              // its longest word (the same reasoning as `numberOfPacks` in the
              // width config), and the preset's 5rem growth CAP has to go with
              // it or the column lands on its cap and can't be dragged (#601).
              // textLabel overrides the preset's "Comment" for the Columns
              // popover and the card's field label.
              ...getCellDefinition('comment', {
                textLabel: () => t('label.supplier-comment'),
              }),
              size: remToPx(5),
              maxSize: remToPx(12),
              // The popover's own heading and the trigger's accessible name —
              // "Comment" by default, which is the other column's word.
              cell: info => (
                <Comment
                  comment={info.getValue<string | null>()}
                  label={t('label.supplier-comment')}
                />
              ),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      // Doses (H5) — units received × doses per unit; vaccines-in-doses pref,
      // vaccine items only.
      ...(prefs().manageVaccinesInDoses
        ? [
            {
              c: {
                accessor: line => {
                  const it = line.item;
                  return it?.isVaccine
                    ? line.numberOfPacks * line.packSize * it.doses
                    : '';
                },
                id: 'doses',
              },
              header: () => t('label.doses'),
              ...getCellDefinition('doses'),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      // Auth status — gated by the authorisation preference. Header "Auth
      // status" (not the generic "Status"); values humanised from the raw
      // PENDING/PASSED/REJECTED enum (spec col 18 / M6).
      ...(prefs().externalInboundShipmentLinesMustBeAuthorised
        ? [
            {
              c: {
                accessor: line => {
                  switch (line.status) {
                    case 'PENDING':
                      return t('label.pending');
                    case 'PASSED':
                      return t('label.passed');
                    case 'REJECTED':
                      return t('label.rejected');
                    default:
                      return '';
                  }
                },
                id: 'authStatus',
              },
              header: () => t('label.auth-status'),
              // Pending/Passed/Rejected as text; no CELL_DEF key, and "Auth
              // status" is the binding constraint.
              ...getTextCell(),
              size: remToPx(7),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      // Pack prices — manual shipments only (PO-linked derive from the order).
      ...(isManual
        ? [
            {
              c: { key: 'costPricePerPack' },
              header: () => t('label.pack-cost-price'),
              ...getCellDefinition('costPricePerPack'),
            } satisfies Column<Line, SortKey>,
            {
              c: { key: 'sellPricePerPack' },
              header: () => t('label.pack-sell-price'),
              ...getCellDefinition('sellPricePerPack'),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      {
        c: {
          // Placeholder lines (0 packs, nothing shipped) have no
          // meaningful total — blank (null → empty currency cell) rather
          // than a zero amount (ui-surface § line table).
          accessor: line =>
            isPlaceholderLine(line) ? null : line.totalBeforeTax,
          id: 'total',
        },
        header: () => t('label.total'),
        ...getCellDefinition('total'),
        // The whole shipment's, not this page's — the lines are server-paged.
        footer: () =>
          formatCurrencyCell(current()?.pricing.stockTotalBeforeTax),
      },
      // Donor — gated by the donor-tracking preference.
      ...(prefs().allowTrackingOfStockByDonor
        ? [
            {
              c: { accessor: line => line.donor?.name ?? '', id: 'donor' },
              header: () => t('label.donor'),
              // The `donor` preset, NOT `name`: `name` is the text SINK
              // (18.75rem, uncapped) — the width the item-name column earns
              // by being the row's identity. A second sink beside it just
              // eats the table.
              ...getCellDefinition('donor'),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
      {
        c: {
          accessor: line => line.manufacturer?.name ?? '',
          id: 'manufacturer',
        },
        header: () => t('label.manufacturer'),
        ...getCellDefinition('manufacturer'),
      },
      {
        c: { key: 'manufactureDate' },
        header: () => t('label.manufacture-date'),
        ...getCellDefinition('manufactureDate'),
      },
      // Program and Campaign (spec S1 line-table cols 26-27 / L3) — manual
      // shipments only. Two independent fields, so two columns: one combined
      // column would hide the program on a line carrying both.
      ...(isManual
        ? [
            {
              c: {
                accessor: line => line.program?.name ?? '',
                id: 'program',
              },
              header: () => t('label.program'),
              ...getCellDefinition('program'),
            } satisfies Column<Line, SortKey>,
            {
              c: {
                accessor: line => line.campaign?.name ?? '',
                id: 'activity',
              },
              header: () => t('label.activity'),
              // The `campaign` preset, as the stocktake line table uses — not
              // the `name` text sink.
              ...getCellDefinition('activity'),
            } satisfies Column<Line, SortKey>,
          ]
        : []),
    ];
  };

  return (
    // info()/rows() are read non-suspending (above), so the initial-load
    // spinner comes from this <Show> fallback, not from the <Suspense> (which
    // stays only as the lazy-route-chunk boundary). Once the node is present it
    // stays rendered through every refetch — no remount of the open editor. A
    // read the server answers as not found is the not-found deep-link alert;
    // a failed one keeps the spinner, under the global error modal.
    <Suspense fallback={<Spinner center />}>
      <Show
        when={info()}
        fallback={
          <Show when={notFound(data)} fallback={<Spinner center />}>
            <NotFoundNotice
              testId="shipment-not-found-notice"
              title={t('error.shipment-not-found')}
              description={t('messages.click-to-return-to-shipments')}
              onClose={() =>
                navigate(`/${params.storeId}/replenishment/inbound-shipment`)
              }
            />
          </Show>
        }
      >
        {node => (
          <Tabs value={activeTab()} onValueChange={setActiveTab}>
            <Page
              fillBody
              sidePanelOpen={sidePanelOpen()}
              sidePanelTitle={t('heading.details')}
              onSidePanelClose={() => setSidePanelOpen(false)}
              sidePanelContent={
                <InboundShipmentSidePanel
                  storeId={params.storeId}
                  node={node()}
                  disabled={isDisabled()}
                  deleteDisabled={deleteDisabled()}
                  editReason={editReason()}
                  copyReason={copyReason()}
                  hasLines={hasLines()}
                  scope={scope()}
                  edit={edit}
                  donorTracking={prefs().allowTrackingOfStockByDonor}
                  foreignCurrencyAllowed={prefs().issueInForeignCurrency}
                  onSaveField={saveField}
                  onSaved={onNodeSaved}
                  onDeleted={onDeleted}
                />
              }
              header={
                <Header>
                  {/* No `icon` — the leading glyph is the Replenishment
                      section's, from the shell. The kind icon rides the number
                      crumb (see `crumbs`). */}
                  <Breadcrumb crumbs={crumbs(node())} />
                  {/* Every control here collapses to its icon on a narrow
                      viewport (`collapsible="narrow"`, label kept as the
                      accessible name and repeated as a tooltip — the outbound
                      header's tier). Labelled, this cluster needs more width
                      than a tablet's header has left beside the breadcrumb, so
                      it wrapped onto a row of its own — and on a short screen
                      that row costs table rows, which are worth more. The
                      split button gains an icon for the same reason: collapsed
                      it is nothing but its icon. */}
                  <HeaderButtons>
                    <Show
                      when={activeTab() === 'service-charges' && !addHidden()}
                    >
                      <Button
                        data-testid="add-service-charge-button"
                        icon={<PlusCircleIcon />}
                        collapsible="narrow"
                        disabled={
                          serviceConfigured() !== true || !!editReason()
                        }
                        disabledReason={editReason()}
                        onClick={() => setServiceEditor('add')}
                      >
                        {t('label.add-charge')}
                      </Button>
                    </Show>
                    <Show when={!addHidden()}>
                      <SplitButton
                        icon={<PlusCircleIcon />}
                        collapsible="narrow"
                        options={addOptions()}
                        value="item"
                        testId="add-item-button"
                        menuLabel={t('button.add-item')}
                        shortcut={ALT_N}
                        disabled={!!editReason()}
                        disabledReason={editReason()}
                        onAction={onAddAction}
                      />
                    </Show>
                    {/* Scan — the camera's page-action Scan button (spec S3
                        page actions; barcode-scanning R1). A hardware
                        scanner's status ends the header field row below. */}
                    <ScanButton
                      control={scan}
                      // The permission's reason only where the status would
                      // let the shipment be edited; a status lock has none.
                      disabledReason={addHidden() ? undefined : editReason()}
                    />
                    <ExportPrintButton
                      context="INBOUND_SHIPMENT"
                      dataId={node().id}
                      sort={reportSort()}
                    />
                    {/* More — the closed-panel reopen affordance, at the end
                        of the app-bar page-action cluster (spec ui-standards/
                        layout.md → page regions). Shows ONLY while the panel is
                        closed; uses the sidebar glyph (not the info icon), and
                        reopening counts as the user's explicit open choice. */}
                    <Show when={!sidePanelOpen()}>
                      <Button
                        variant="secondary"
                        icon={<SidebarIcon />}
                        collapsible="narrow"
                        title={t('button.more')}
                        data-testid="open-detail-panel-button"
                        // createSidePanelOpen registers Alt+M; this is the
                        // control that advertises it (ui-surface S2).
                        shortcut={ALT_M}
                        onClick={() => setSidePanelOpen(true)}
                      >
                        {t('button.more')}
                      </Button>
                    </Show>
                  </HeaderButtons>
                  {/* A scan's outcome, inline beside the action that took it
                      — never a toast (controls › action feedback). */}
                  <Show when={scanNoticeShown()}>
                    {notice => (
                      <Toolbar>
                        <Alert
                          severity={notice().severity}
                          testId="scan-notice"
                        >
                          {notice().text}
                        </Alert>
                      </Toolbar>
                    )}
                  </Show>
                  {/* The header field cluster — never a hand-rolled <Toolbar>
                      (ui/docs/PAGES.md § header field cluster). The kind banner
                      (spec S3, kindBannerKeys: manual shipments don't
                      auto-advance; a transfer is driven by the sending side;
                      a PO-linked one says only why Shipped is locked,
                      issue #1588) is
                      the cluster's `alert`: a COMPACT Alert, which is what the
                      slot takes — it hugs its content at the end of the field
                      row on the bottom baseline and drops to its own line when
                      the row can't hold it. A full-width Alert here would take
                      an equal share of the row like a field. */}
                  <HeaderToolbar
                    alert={
                      <>
                        <Show
                          when={kindBannerKeys(node())
                            .map(key => t(key))
                            .join(' ')}
                        >
                          {text => (
                            <Alert severity="info" compact>
                              {text()}
                            </Alert>
                          )}
                        </Show>
                        <ScanStatus control={scan} />
                      </>
                    }
                  >
                    <InboundShipmentDetailToolbar
                      storeId={params.storeId}
                      node={node()}
                      disabled={isDisabled()}
                      editReason={editReason()}
                      edit={edit}
                      backdatingEnabled={prefs().backdatingEnabled}
                      backdatingMaxDays={prefs().backdatingMaxDays}
                      onSaveField={saveField}
                    />
                    {/* PROMINENT custom fields for the scope — stay in the
                        toolbar even when the shipment is read-only, just
                        disabled (spec/ui-standards/custom-fields). They wear
                        their own labels like the fields above (the cluster's
                        `field` layout). */}
                    <CustomFieldsToolbar
                      scope="inbound_shipment"
                      recordId={node().id}
                      values={node().customFields}
                      disabled={isDisabled()}
                      layout="field"
                      onSave={patch => void saveField({ customFields: patch })}
                    />
                  </HeaderToolbar>
                  <TabList tabs={tabs()} />
                </Header>
              }
              contentFooter={
                <Show
                  when={selectedIds().length > 0}
                  fallback={
                    <InboundShipmentStatusFooter
                      storeId={params.storeId}
                      node={node()}
                      disabled={statusLocked()}
                      disabledReason={editReason()}
                      verifyReason={verifyReason()}
                      isExternal={isExternal()}
                      onSetHold={setHold}
                      onAdvanced={onAdvanced}
                      pagination={linePagination()}
                    />
                  }
                >
                  <ContentFooter testId="actions-footer">
                    <strong data-testid="selected-rows-count">
                      {selectedIds().length} {t('label.selected')}
                    </strong>
                    <DeleteLinesAction
                      storeId={params.storeId}
                      isExternal={isExternal()}
                      selectedIds={selectedIds}
                      disabled={bulkLocked()}
                      disabledReason={editReason()}
                      onChanged={onLinesChanged}
                      onError={stampErrors}
                    />
                    <ZeroLineQuantityAction
                      storeId={params.storeId}
                      isExternal={isExternal()}
                      selectedIds={selectedIds}
                      disabled={bulkLocked()}
                      disabledReason={editReason()}
                      onChanged={onLinesChanged}
                      onError={stampErrors}
                    />
                    <ChangeLocationAction
                      storeId={params.storeId}
                      isExternal={isExternal()}
                      selectedIds={selectedIds}
                      disabled={bulkLocked()}
                      disabledReason={editReason()}
                      locations={locations()}
                      locationsLoading={locationsData.loading}
                      requiredVolume={selectedVolume}
                      onChanged={onLinesChanged}
                      onError={stampErrors}
                    />
                    <ChangeCampaignProgramAction
                      storeId={params.storeId}
                      isExternal={isExternal()}
                      selectedIds={selectedIds}
                      selectedItemIds={selectedItemIds}
                      disabled={bulkLocked()}
                      disabledReason={editReason()}
                      onChanged={onLinesChanged}
                      onError={stampErrors}
                    />
                    {/* Approve/Reject/Pending — only when the store requires
                        authorisation of these shipments' lines. */}
                    <Show
                      when={
                        prefs().externalInboundShipmentLinesMustBeAuthorised
                      }
                    >
                      <AuthoriseLinesAction
                        storeId={params.storeId}
                        isExternal={isExternal()}
                        selectedIds={selectedIds}
                        disabled={bulkLocked()}
                        disabledReason={editReason()}
                        authoriseReason={authoriseReason()}
                        onChanged={onLinesChanged}
                        onError={stampErrors}
                      />
                    </Show>
                    {/* Return selected lines → supplier-return create flow
                        (spec/supplier-returns § from an originating inbound
                        shipment). Shown at every status; a non-returnable
                        status explains rather than acts. */}
                    <ReturnFromInboundAction
                      storeId={params.storeId}
                      shipmentId={node().id}
                      shipmentInvoiceNumber={node().invoiceNumber}
                      supplierId={node().otherPartyId}
                      supplierName={node().otherPartyName}
                      status={node().status}
                      stockLineIds={() =>
                        rows()
                          .filter(line => selectedIds().includes(line.id))
                          .map(line => line.stockLine?.id)
                          .filter((id): id is string => !!id)
                      }
                      onDone={() => setSelectedIds([])}
                    />
                    {/* The pager rides the selection face as well: ticking a
                        row must not strip the way to the rest of the lines. */}
                    <Pagination {...linePagination()} inBar />
                    <ContentFooterActions>
                      <Button
                        variant="secondary"
                        icon={<CloseIcon />}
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
                  // The pager is in the status footer: `page` lets the
                  // table go back to its first row when the page changes.
                  page={linePagination()}
                  loading={linesData.loading}
                  sort={currentSort()}
                  onSort={onSort}
                  onRowClick={openRow}
                  // A line the last bulk op failed reads in the error tone
                  // (spec S8 → per-line indicators).
                  rowTone={line =>
                    lineErrors().has(line.id) ? 'error' : undefined
                  }
                  // Placeholder rows (ui-surface § line table):
                  // CARD_TABLE_MODEL.md § rowAccent.
                  rowTint={line =>
                    isPlaceholderLine(line) ? 'unfinished' : undefined
                  }
                  rowAccent={line =>
                    isPlaceholderLine(line) ? 'unfinished' : undefined
                  }
                  // Error wins when both hold.
                  cardTone={line =>
                    lineErrors().has(line.id)
                      ? 'error'
                      : isPlaceholderLine(line)
                        ? 'info'
                        : undefined
                  }
                  emptyMessage={t('error.no-inbound-items')}
                  empty={
                    // The empty state's create affordance takes the shared
                    // nothing-here id — NOT `add-item-button`, which is the
                    // Add-item split button's prefix (it generates
                    // add-item-button-main / -dropdown, so re-stamping it here
                    // collided with them).
                    addHidden() ? undefined : (
                      <Button
                        variant="ghost"
                        shortcut={ALT_N}
                        disabled={!!editReason()}
                        disabledReason={editReason()}
                        data-testid="nothing-here-create-button"
                        onClick={openAdd}
                      >
                        {t('button.add-item')}
                      </Button>
                    )
                  }
                  enableSelection
                  selectedIds={selectedIds()}
                  onSelectionChange={setSelectedIds}
                  config={tableConfig.config()}
                  setConfig={tableConfig.setConfig}
                  onSaveGlobalDefault={
                    tableConfig.offerGlobalDefault()
                      ? tableConfig.saveGlobalTableConfig
                      : undefined
                  }
                  saveGlobalDefaultReason={tableConfig.globalDefaultReason()}
                />
              </TabPanel>
              <Show when={isExternal()}>
                <TabPanel value="financial">
                  <InboundFinancialPanel node={node()} rows={rows()} />
                </TabPanel>
                <TabPanel value="costs">
                  <InboundCostsPanel
                    node={node()}
                    disabled={isDisabled()}
                    onSave={saveField}
                  />
                </TabPanel>
                <TabPanel value="delivery">
                  <InboundDeliveryPanel node={node()} rows={rows()} />
                </TabPanel>
              </Show>
              <TabPanel value="service-charges">
                <InboundServiceChargesPanel
                  storeId={params.storeId}
                  invoiceId={node().id}
                  isExternal={isExternal()}
                  disabled={isDisabled()}
                  serviceItems={gated(serviceItems)}
                  editor={serviceEditor()}
                  onEditorChange={setServiceEditor}
                  onChanged={() => void refetchInfo()}
                />
              </TabPanel>
              <TabPanel value="documents">
                <InboundDocumentsPanel
                  node={node()}
                  disabled={isDisabled()}
                  onChanged={() => void refetchInfo()}
                />
              </TabPanel>
              <TabPanel value="custom-fields">
                {/* Custom fields for the inbound_shipment scope — disabled once
                    the shipment is read-only; prominent fields live in the
                    toolbar, so the tab shows the rest. */}
                <CustomFieldsEditTab
                  scope="inbound_shipment"
                  promoteToToolbar
                  disabled={isDisabled()}
                  values={node().customFields}
                  onSave={patch =>
                    saveField({ customFields: patch }).then(r => r.ok)
                  }
                />
              </TabPanel>
              <TabPanel value="log">
                <ActivityLogPanel
                  storeId={params.storeId}
                  recordId={node().id}
                />
              </TabPanel>

              <InboundShipmentLineEditModal
                open={editState() != null}
                onClose={() => {
                  setEditState(undefined);
                  // A scan it refused is over: its notice on the screen too.
                  if (capture.discarded()) setScanNotice(undefined);
                  capture.editorClosed();
                }}
                scanDiscarded={capture.discarded()}
                storeId={params.storeId}
                invoiceId={node().id}
                isExternal={isExternal()}
                initialItemId={editState()?.itemId}
                initialLineId={editState()?.lineId}
                purchaseOrderId={node().purchaseOrderId ?? undefined}
                defaultDonor={
                  node().defaultDonor ??
                  node().purchaseOrder?.donor ??
                  undefined
                }
                campaign={node().campaign ?? null}
                // Gates the editor's internal-order banner, on the same rule as
                // the Units requested column so the two can't disagree.
                requisitionId={
                  showsOrderContext() ? node().requisition?.id : undefined
                }
                // Cost price is read-only only when the shipment carries a
                // source link — NOT merely because the supplier is another
                // store (spec rules → header fields / OMS-REG-REPL-09.12). A
                // manual internal-supplier shipment keeps cost editable.
                costLocked={sourceLinked()}
                foreignCurrency={foreignCurrency()}
                // Packs shipped / Shipped pack size are the SENDING side's
                // record of what left its shelf, so the receiver may read them
                // but not retype them. Passed separately from costLocked even
                // though the two resolve alike: they are separate rules that
                // merely coincide, and reading one as the other is how this
                // field came to be editable on transfers.
                shippedLocked={sourceLinked()}
                readOnly={isDisabled()}
                // Signing a batch off is the authorise permission's (spec
                // rules → line authorisation); the editor mirrors it.
                canAuthorise={hasPermission(
                  'INBOUND_SHIPMENT_EXTERNAL_AUTHORISE'
                )}
                locations={locations()}
                prefs={{
                  vvm: prefs().manageVvmStatusForStock,
                  donor: prefs().allowTrackingOfStockByDonor,
                  doses: prefs().manageVaccinesInDoses,
                  authorisation:
                    prefs().externalInboundShipmentLinesMustBeAuthorised,
                  promptBatchExpiry:
                    prefs().promptForBatchAndExpiryOnInboundShipments,
                }}
                onSaved={onLinesChanged}
                onRequestNext={nextItem}
              />
              <CaptureWindow control={capture} />
              {/* "Which item is this barcode?" — asked before the window opens
                  when a barcode is mapped to several items. */}
              <capture.Chooser />
              <AddFromMasterListModal
                open={masterListOpen()}
                onClose={() => {
                  setMasterListOpen(false);
                  capture.editorClosed();
                }}
                storeId={params.storeId}
                invoiceId={node().id}
                onAdded={onLinesChanged}
              />
              <Show when={node().requisition}>
                {req => (
                  <AddFromInternalOrderModal
                    open={internalOrderOpen()}
                    onClose={() => {
                      setInternalOrderOpen(false);
                      capture.editorClosed();
                    }}
                    storeId={params.storeId}
                    invoiceId={node().id}
                    requisitionId={req().id}
                    isExternal={isExternal()}
                    onAdded={onLinesChanged}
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

export default InboundShipmentDetailView;
