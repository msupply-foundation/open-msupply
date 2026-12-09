import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  on,
  onCleanup,
  Match,
  Show,
  Switch,
  untrack,
  type Component,
  type JSX,
} from 'solid-js';
import { useSearchParams } from '@solidjs/router';
import { localisedDate, localisedDateTime, t } from '@/intl';
import { createTableConfig } from '@/api/createTableConfig';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { LinkButton } from '@/ui/elements/buttons/LinkButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ErrorDetails } from '@/ui/elements/feedback/ErrorDetails';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { StatusChip } from '@/ui/elements/feedback/StatusChip';
import { SearchField } from '@/ui/elements/inputs/SearchField';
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
import { Text } from '@/ui/elements/typography/Text';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  DownloadIcon,
  ExternalLinkIcon,
  PlusCircleIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import { remToPx } from '@/ui/utils/rem';
import { notCounted, type TrackSave } from '../procurement/frame/saveTracker';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { ToConfirmNotice } from '../procurement/frame/ToConfirmNotice';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import { closingDateOnHshNote } from '../procurement/frame/tenderDetails';
import { AddSuppliersWindow } from './AddSuppliersWindow';
import { ConfirmTenderWindow } from './ConfirmTenderWindow';
import { PageNoticeAlert } from '../procurement/frame/PageNoticeAlert';
import { createDeadlineClock } from './deadlineClock';
import {
  downloadQuoteTemplate,
  QuoteTemplateWindow,
} from './QuoteTemplateWindow';
import {
  AddSuppliersArrow,
  ChangeRouteWindow,
  DatesCardView,
  RouteLine,
  RouteQuestion,
  withEmphasis,
} from './SourceRoute';
import {
  asksRoute,
  bandOnlyOpensHsh,
  bandOpensHsh,
  confirmPlacement,
  datesCard,
  effectiveRoute,
  HSH_STAGE_TEXT,
  hshStage,
  hshStageLine,
  routeChange,
  routeVariables,
  showsRouteLine,
  stageOpensHsh,
  stageShowsUploaded,
  stageUploads,
  yourselfLine,
  type HshPublication,
  type HshUpload,
  type Route,
} from './routeChoice';
import { SupplierWindow } from './SupplierWindow';
import { ReturnToPlanningWindow } from './StatusMoveWindows';
import { UploadToHshWindow } from './UploadToHshWindow';
import { UploadedToHshButton } from './UploadedToHshButton';
import {
  checkChangedTender,
  checksAgainOnReturn,
  hshPublication,
  publishedNotice,
  knownPublication,
  publishedWhileOpen,
  downloadHint,
  downloadLabel,
  downloadLocked,
  downloadOutcome,
  showsDownloadAction,
  hshChip,
  hshChipColour,
  hshChipLabel,
  hshClosesOn,
  hshUploadProgress,
  isUploadedToHsh,
  lostDownloadLanded,
  notLoadedLines,
  showsUploadAction,
  uploadStoppedByDeadline,
  showsDeadlineWarning,
} from './hsh';
import {
  CheckTenderOnHsh,
  DownloadTenderQuotesFromHsh,
} from './tenderHsh.generated';
import {
  hasSourceGap,
  sourceGapStillListed,
  sourceStepFlag,
  showsSourceStepNote,
} from './confirmWindow';
import { confirmTenderAction, showsReturnToPlanning } from './statusMoves';
import {
  addSuppliersAction,
  canChangeSuppliers,
  confirmedLine,
  deadlinePassed,
  DEFAULT_SORT,
  keptSelection,
  lineCountFrom,
  nextEvaluateAction,
  openedSupplier,
  quoteTemplateAction,
  removeBlocked,
  removeQuestion,
  removeRefusalMessage,
  removeRefusals,
  routeRow,
  sentLine,
  supplierTemplateAction,
  showsCounts,
  shownSuppliers,
  suppliersEmptyState,
  type InvitedSupplier,
  type SupplierColumn,
  type SupplierSort,
  type TenderStatus,
} from './invitedSuppliers';
import {
  DeleteTenderSuppliers,
  TenderSourceSetup,
  TenderSuppliers,
  UpdateTenderAdvertisingRoute,
} from './tenderSuppliers.generated';
import styles from './SourceTab.module.css';

const REMOVE_REASON_ID = 'tender-suppliers-remove-reason';
const ADD_REASON_ID = 'tender-suppliers-add-reason';
const ROW_TEMPLATE_REASON_ID = 'tender-supplier-template-reason';
const DOWNLOAD_REASON_ID = 'tender-source-download-reason';
const UPLOAD_REASON_ID = 'tender-source-upload-reason';

// The tab's own changes, for the header's save status (saveTracker.ts): the
// route chosen on the tab, and Remove. The Change route window keeps its own
// Save button instead. Neither change holds anything once refused, so a
// re-read of the suppliers (which every answer to them starts) shows what is
// kept again.
const SOURCE_TAB = 'source:tab';
const TAB_ROUTE_KEY = `${SOURCE_TAB}:route`;
const REMOVE_SUPPLIERS_KEY = `${SOURCE_TAB}:remove-suppliers`;

/**
 * The Source tab of the tender page (spec/procurement/sourcing ui-surface
 * SR1): the route row with Return to Planning at Confirmed, the step note, the
 * invited suppliers list with its search, counts, Add suppliers, Quote
 * template and Remove, and Confirm tender or Next: Evaluate in the page's
 * footer. A row opens the supplier window (SR3); Quote template opens its
 * window (SR6).
 *
 * On Health Supply Hub (spec/procurement/hsh ui-surface H2) the stage page
 * has the step's button: Confirm tender, Upload to Health Supply Hub (H3),
 * Open on Health Supply Hub while the upload has left it a draft there for
 * the user to invite suppliers and publish, or Download bids, greyed out until
 * the deadline. Once the tender is uploaded the tab checks it on HSH each time
 * it opens, which moves it to Advertised once it has been published there, and
 * the band at the top links to its page there. Download bids
 * runs at once, as the tenders prototype has it: its notice says what came
 * and what didn't, and once bids have arrived the page opens Evaluate.
 * Suppliers who bid arrive with their bids, and the list then takes the
 * stage page's place, with Download bids in its toolbar.
 */
export const SourceTab: Component = () => {
  const page = useTenderPage();
  const [searchParams, setSearchParams] = useSearchParams<{
    tab?: string;
    gaps?: string;
  }>();
  const canMutate = () => hasPermission('TENDER_MUTATE');
  const canConfirm = () => hasPermission('TENDER_CONFIRM');
  const status = () => page.tender()?.status ?? 'PLANNING';

  // Whether the server is connected to HSH, who confirmed the tender, and
  // how many lines it has. Re-read on a status move; the tab mounts each time
  // it is opened, so a line added on the Items tab is counted. Read without
  // suspending: the tab is open.
  // Keyed by the serialised key, so a frame re-read at the same status doesn't
  // re-read it.
  const [setup] = createResource(
    () => JSON.stringify([page.storeId, page.tenderId, status()]),
    async key => {
      const [storeId, tenderId] = JSON.parse(key) as [string, string];
      const result = await graphqlFetch(TenderSourceSetup, {
        storeId,
        tenderId,
      });
      if (result.kind !== 'success') return undefined;
      const tender =
        result.data.tender.__typename === 'TenderNode'
          ? result.data.tender
          : undefined;
      return {
        hshConnected: result.data.tenderHshConnected,
        tender,
        lineCount: lineCountFrom(result.data.tenderLines),
        documentCount: tender?.documents.length,
      };
    }
  );

  // The invited suppliers, read whole: search and sort run on what is loaded.
  // Read without suspending: inviting and removing re-read it under the open
  // tab, and so does a status move (marking as sent fills in dates sent).
  const [suppliersData, { refetch: refetchSuppliers }] = createResource(
    () => JSON.stringify([page.storeId, page.tenderId, status()]),
    async key => {
      const [storeId, tenderId] = JSON.parse(key) as [string, string];
      const result = await page.saves.refresh(
        SOURCE_TAB,
        graphqlFetch(TenderSuppliers, { storeId, tenderId }),
        read => read.kind === 'success'
      );
      return result.kind === 'success' &&
        result.data.tenderSuppliers.__typename === 'TenderSupplierConnector'
        ? result.data.tenderSuppliers.nodes
        : undefined;
    }
  );
  const suppliers = (): InvitedSupplier[] => gated(suppliersData) ?? [];
  // Leaving the tab drops a refusal shown on it.
  onCleanup(() => page.saves.discard(SOURCE_TAB));
  const loaded = () => gated(suppliersData) !== undefined;

  // How far the upload to HSH has got (hsh rules § uploading a tender).
  const uploaded = () => isUploadedToHsh(page.tender());
  const hshUpload = (): HshUpload => hshUploadProgress(page.tender());
  const uploadStarted = () => hshUpload() !== 'none';

  // Where an uploaded tender has got to on HSH (hsh rules § checking HSH):
  // checked each time the tab opens, as the tab mounts on opening, once an
  // upload completes, and while the tender is a draft on HSH, each time the
  // user comes back to the tab. Read without suspending: the tab is open. A
  // check that finds the tender published moves it to Advertised, and one
  // that finds HSH's closing date changed saves it as the deadline, so the
  // page's tender is read again.
  // When the last check started, so coming back to the tab doesn't check
  // again within a short gap of it.
  let lastCheckAt: number | undefined;
  const [hshCheckData, { refetch: refetchHshCheck }] = createResource(
    () => {
      const node = page.tender();
      return node?.advertisingRoute === 'HSH' &&
        node.hshUploadedDatetime &&
        node.status !== 'FINALISED'
        ? JSON.stringify([
            page.storeId,
            page.tenderId,
            node.hshUploadedDatetime,
          ])
        : false;
    },
    async key => {
      const [storeId, tenderId] = JSON.parse(key) as [string, string];
      lastCheckAt = Date.now();
      const result = await graphqlFetch(CheckTenderOnHsh, {
        storeId,
        input: { id: tenderId },
        timezoneOffset: browserTimezoneOffsetHours(),
      });
      return result.kind === 'success' &&
        result.data.checkTenderOnHsh.__typename === 'TenderHshCheckNode'
        ? result.data.checkTenderOnHsh
        : undefined;
    }
  );
  const hshCheck = () => gated(hshCheckData);
  const onHsh = () => hshPublication(hshCheck());
  let lastFocused: HTMLElement | undefined;
  let stageHeading: HTMLElement | undefined;
  // The user publishes a draft on HSH in another browser tab or window, so
  // coming back to this one checks again: listened for only while the
  // tender is a draft there.
  createEffect(() => {
    if (!stageOpensHsh(stage())) return;
    const checkOnReturn = () => {
      if (
        checksAgainOnReturn(
          stage(),
          document.visibilityState,
          hshCheckData.loading,
          lastCheckAt === undefined ? Infinity : Date.now() - lastCheckAt
        )
      )
        void refetchHshCheck();
    };
    // The last element focused while the step was on the page: its Open on
    // Health Supply Hub, once the user has pressed it.
    const noteFocus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) lastFocused = event.target;
    };
    document.addEventListener('visibilitychange', checkOnReturn);
    window.addEventListener('focus', checkOnReturn);
    document.addEventListener('focusin', noteFocus);
    onCleanup(() => {
      document.removeEventListener('visibilitychange', checkOnReturn);
      window.removeEventListener('focus', checkOnReturn);
      document.removeEventListener('focusin', noteFocus);
    });
  });
  // A check that finds the tender published, after an earlier one found it
  // a draft, says so at the top of the page. The step the user was on has
  // gone, so focus moves to the stage heading when it was in that step.
  // Compared with what the tab last knew, so a check in between that
  // couldn't reach HSH doesn't hide the change.
  let knownOnHsh: HshPublication | undefined;
  createEffect(
    on(onHsh, now => {
      const before = knownOnHsh;
      knownOnHsh = knownPublication(now, before);
      if (!publishedWhileOpen(now, before)) return;
      const movedTo = untrack(() => hshCheck()?.tender.status ?? status());
      if (movedTo) page.setNotice(publishedNotice(movedTo));
      if (lastFocused && !lastFocused.isConnected)
        queueMicrotask(() => stageHeading?.focus());
      lastFocused = undefined;
    })
  );
  createEffect(
    on(hshCheck, check => {
      if (
        checkChangedTender(
          check,
          untrack(() => page.tender())
        )
      )
        page.refetch();
    })
  );
  const [uploadOpen, setUploadOpen] = createSignal(false);

  const [search, setSearch] = createSignal('');
  const [sort, setSort] = createSignal<SupplierSort>(DEFAULT_SORT);
  const rows = createMemo(() => shownSuppliers(suppliers(), search(), sort()));

  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  // A re-read drops any selected supplier that is gone.
  createEffect(
    on(suppliers, list => {
      const kept = keptSelection(list, selectedIds());
      if (kept.length !== selectedIds().length) setSelectedIds(kept);
    })
  );

  const [addOpen, setAddOpen] = createSignal(false);
  const [removeOpen, setRemoveOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();

  // The Source step note: the gap is listed once the Confirm window lists it,
  // on arriving from its link (`?gaps=1`), or when the step's flag is still
  // set from before the tab last closed, and stays until a supplier is
  // invited. The tab alone writes the Source step's flag.
  const [listed, setListed] = createSignal(
    searchParams.gaps === '1' ||
      untrack(() => page.stepFlags().source) !== undefined
  );
  createEffect(
    on(
      () => (loaded() ? suppliers().length : undefined),
      (count, previous) => {
        if (count === undefined) return;
        setListed(was => sourceGapStillListed(was, previous, count));
      }
    )
  );
  createEffect(() => {
    if (!loaded()) return;
    if (!routeKnown()) return;
    page.setStepFlag(
      'source',
      sourceStepFlag(
        listed(),
        hasSourceGap(status(), sendRoute(), suppliers().length)
      )
    );
  });
  const showsStepNote = () =>
    loaded() &&
    routeKnown() &&
    showsSourceStepNote(listed(), status(), sendRoute(), suppliers().length);

  // Confirm tender is the page footer's main action while planning, and
  // Next: Evaluate from Responses Received; the bulk-action bar takes the
  // footer's place while rows are selected.
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  // One function each for the tab's life, so an equal action changes nothing.
  const openConfirm = () => setConfirmOpen(true);
  const openEvaluate = () => setSearchParams({ tab: 'evaluate' });
  const confirmAction = () =>
    confirmTenderAction(
      page.tender()?.status,
      { mutate: canMutate(), confirm: canConfirm() },
      selectedIds().length > 0,
      openConfirm
    );
  createEffect(() =>
    page.setNextAction(
      'source',
      (routeKnown() && confirmPlacement(sendRoute()) === 'footer'
        ? confirmAction()
        : undefined) ??
        nextEvaluateAction(
          page.tender()?.status,
          selectedIds().length > 0,
          openEvaluate
        )
    )
  );
  onCleanup(() => page.setNextAction('source', undefined));

  const [returnOpen, setReturnOpen] = createSignal(false);

  const changeSuppliers = () => canChangeSuppliers(status(), canMutate());
  const direct = () => page.tender()?.sourcingType === 'DIRECT_CONTRACTING';
  const addAction = () =>
    addSuppliersAction(
      status(),
      page.tender()?.sourcingType ?? 'COMPETITIVE',
      suppliers().length,
      canMutate(),
      sendRoute()
    );
  const lineCount = () => gated(setup)?.lineCount;
  const templateAction = () => quoteTemplateAction(sendRoute());

  const route = () => {
    const node = page.tender();
    return node
      ? routeRow(node.status, node.advertisingRoute, uploaded())
      : undefined;
  };

  const confirmedTender = () => gated(setup)?.tender;

  // How the tender reaches suppliers (rules § advertising route). Known once
  // the setup read says whether the server is connected to HSH, so the page
  // never shows one route's page and then the other's.
  const hshConnected = () => gated(setup)?.hshConnected;
  const sendRoute = (): Route | null =>
    effectiveRoute(
      page.tender()?.advertisingRoute,
      page.tender()?.sourcingType ?? 'COMPETITIVE'
    );
  const routeKnown = () => hshConnected() !== undefined && !!page.tender();
  const asking = () => routeKnown() && asksRoute(sendRoute(), status());
  const lineShown = () =>
    showsRouteLine(
      sendRoute(),
      page.tender()?.sourcingType ?? 'COMPETITIVE',
      hshConnected() ?? false,
      status()
    );
  const change = () =>
    routeChange(sendRoute(), status(), canMutate(), canConfirm());
  const [routeWindowOpen, setRouteWindowOpen] = createSignal(false);
  const [choosing, setChoosing] = createSignal(false);

  /** Sends the route: kept, refused with the server's reason, or neither
   * when the server wasn't reached. */
  const putRoute = async (
    next: Route
  ): Promise<{ kept: boolean; refused?: string }> => {
    const result = await graphqlFetch(
      UpdateTenderAdvertisingRoute,
      routeVariables(page.storeId, page.tenderId, next)
    );
    if (result.kind !== 'success') return { kept: false };
    const response = result.data.updateTenderAdvertisingRoute;
    return response.__typename === 'UpdateTenderAdvertisingRouteError'
      ? { kept: false, refused: response.error.description }
      : { kept: true };
  };
  /** Chooses or changes the route; the server removes the suppliers added
   * here when the tender moves onto HSH. Resolves to the server's reason when
   * it refuses, for the question to show on the tab and the Change window
   * inside itself, where the tab's alert would be behind the window. */
  const saveRoute = async (
    next: Route,
    track: TrackSave = notCounted
  ): Promise<string | undefined> => {
    setError(undefined);
    setChoosing(true);
    const sending = putRoute(next);
    await track(sending.then(answer => answer.kept));
    const answer = await sending;
    setChoosing(false);
    if (!answer.kept && answer.refused === undefined) return;
    if (answer.kept) setRouteWindowOpen(false);
    void refetchSuppliers();
    page.refetch();
    return answer.refused;
  };

  /** Removes the selected suppliers; resolves to whether every one was
   * removed, a refusal shown on the tab. */
  const sendRemove = async (): Promise<boolean> => {
    const before = suppliers();
    const result = await graphqlFetch(DeleteTenderSuppliers, {
      storeId: page.storeId,
      ids: selectedIds(),
    });
    if (result.kind !== 'success') return false;
    const refused = removeRefusals(result.data.deleteTenderSuppliers, before);
    if (refused.reason) setError(removeRefusalMessage(refused));
    setSelectedIds([]);
    void refetchSuppliers();
    return !refused.reason;
  };
  const remove = async () => {
    setRemoveOpen(false);
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    await page.saves.track(REMOVE_SUPPLIERS_KEY, sendRemove());
    setBusy(false);
  };

  // The supplier whose window a row opened.
  const [openedId, setOpenedId] = createSignal<string>();
  const openedRow = () => openedSupplier(suppliers(), openedId());
  const openSupplier = (row: InvitedSupplier) => setOpenedId(row.id);
  const [templateOpen, setTemplateOpen] = createSignal(false);
  const openQuoteTemplate = () => setTemplateOpen(true);

  // A row's Download: that supplier's template, straight away.
  const [downloadingId, setDownloadingId] = createSignal<string>();
  const downloadRowTemplate = async (row: InvitedSupplier) => {
    setDownloadingId(row.id);
    setError(undefined);
    const message = await downloadQuoteTemplate(
      page.storeId,
      row,
      page.tender()?.number,
      status() === 'PLANNING'
    );
    setDownloadingId(undefined);
    if (message) setError(message);
  };
  const rowTemplate = () => supplierTemplateAction(lineCount());

  // The template column is pinned to the table's end, so Download stays in
  // reach while the table scrolls sideways.
  const tableConfig = createTableConfig({
    tableId: 'tender-source-suppliers',
    defaultConfig: {
      base: { columnPinning: { right: ['quoteTemplate'] } },
      compact: {},
    },
  });

  const currentSort = (): SortState<SupplierColumn> => sort();
  const onSort = (key: SupplierColumn, desc: boolean) => setSort({ key, desc });

  const countColumn = (
    id: SupplierColumn,
    header: () => string,
    value: (row: InvitedSupplier) => number
  ): Column<InvitedSupplier, SupplierColumn> => ({
    c: { accessor: value, id },
    sortKey: id,
    header,
    ...getNumberCell(),
    size: remToPx(7),
  });

  const columns = (): Column<InvitedSupplier, SupplierColumn>[] => [
    {
      c: { accessor: row => row.supplier.name, id: 'name' },
      sortKey: 'name',
      header: () => t('label.supplier'),
      ...getCellDefinition('name', { headerPosition: 'primary' }),
      // The From Health Supply Hub badge beside the name (hsh ui-surface
      // H2): a supplier HSH added when its quotes were downloaded.
      cell: info => (
        <HStack gap="sm" align="center" wrap>
          {info.row.original.supplier.name}
          <Show when={info.row.original.addedBy === 'HSH'}>
            <StatusBadge
              tone="info"
              label={t('tender.sourcing.from-hsh')}
              testId="tender-supplier-from-hsh"
            />
          </Show>
        </HStack>
      ),
    },
    {
      c: { accessor: row => row.supplier.code, id: 'code' },
      sortKey: 'code',
      header: () => t('label.code'),
      ...getCellDefinition('code'),
    },
    {
      c: { key: 'dateSent' },
      sortKey: 'dateSent',
      header: () => t('label.sent'),
      ...getDateCell(),
      size: remToPx(8),
    },
    {
      c: { key: 'dateResponded' },
      sortKey: 'dateResponded',
      header: () => t('tender.sourcing.responded'),
      ...getDateCell(),
      size: remToPx(8),
    },
    {
      c: {
        accessor: row => row.supplierReference ?? '',
        id: 'supplierReference',
      },
      sortKey: 'supplierReference',
      header: () => t('tender.sourcing.their-reference'),
      ...getTextCell(),
      size: remToPx(9),
    },
    {
      c: { key: 'validUntilDate' },
      sortKey: 'validUntilDate',
      header: () => t('tender.sourcing.valid-until'),
      ...getDateCell(),
      size: remToPx(8),
    },
    ...(showsCounts(status())
      ? [
          countColumn(
            'linesBid',
            () => t('tender.sourcing.lines-bid'),
            row => row.counts.linesBid
          ),
          countColumn(
            'quoteCount',
            () => t('tender.quote.quotes'),
            row => row.counts.quotes
          ),
          countColumn(
            'preferredCount',
            () => t('tender.quote.preferred'),
            row => row.counts.preferred
          ),
          countColumn(
            'acceptableCount',
            () => t('tender.quote.acceptable'),
            row => row.counts.acceptable
          ),
          countColumn(
            'disqualifiedCount',
            () => t('tender.quote.disqualified'),
            row => row.counts.disqualified
          ),
        ]
      : []),
    ...(templateAction().shown
      ? [
          {
            c: { id: 'quoteTemplate' },
            header: () => t('tender.sourcing.quote-template'),
            size: remToPx(9),
            cell: (context: { row: { original: InvitedSupplier } }) => (
              <Button
                variant="ghost"
                size="small"
                icon={<DownloadIcon />}
                data-testid="tender-supplier-template-download"
                disabled={!!rowTemplate().disabledReason}
                aria-describedby={
                  rowTemplate().disabledReason
                    ? ROW_TEMPLATE_REASON_ID
                    : undefined
                }
                loading={downloadingId() === context.row.original.id}
                onClick={event => {
                  event.stopPropagation();
                  void downloadRowTemplate(context.row.original);
                }}
              >
                {t('button.download')}
                {/* Whose template: every row's button reads Download, so a
                    screen reader also hears the supplier. */}
                <span class={styles.visuallyHidden}>
                  {` ${context.row.original.supplier.name}`}
                </span>
              </Button>
            ),
          } satisfies Column<InvitedSupplier, SupplierColumn>,
        ]
      : []),
  ];

  // No supplier listed yet: each route's own page in place of the table.
  const noSuppliers = () => loaded() && suppliers().length === 0;
  const hshPage = () => routeKnown() && noSuppliers() && sendRoute() === 'HSH';
  const yourselfPage = () =>
    routeKnown() &&
    noSuppliers() &&
    sendRoute() === 'OTHER' &&
    addAction().shown;
  // HSH's closing date once a check has read it, as it can be changed there.
  const closing = () =>
    hshCheck()?.closingDatetime ?? page.tender()?.responseDeadlineDatetime;
  // The time, read again the moment the deadline passes, so the stage, the
  // passed-deadline warning, Download bids and the dates card change while
  // the tab is open.
  const now = createDeadlineClock(closing);
  const stage = () =>
    hshStage(
      status(),
      deadlinePassed(closing(), now()),
      hshUpload(),
      hshCheck()?.state === 'CLOSED',
      onHsh()
    );
  const deadlineStopsUpload = () =>
    uploadStoppedByDeadline(stage(), deadlinePassed(closing(), now()));
  const card = () => {
    const node = page.tender();
    return node && status() !== 'PLANNING'
      ? datesCard(node, now(), hshCheck()?.closingDatetime)
      : undefined;
  };
  // Open on Health Supply Hub, and a chip for what the stage heading can't
  // say: HSH couldn't be read, or holds the tender withdrawn or cancelled.
  const chip = () => hshChip(hshCheck());
  // Once bids are ready to download, the band holds only Open on Health
  // Supply Hub, with no closing note (hsh ui-surface H2).
  const linkOnlyBand = () => bandOnlyOpensHsh(hshPage(), stage());
  const closesOn = () =>
    linkOnlyBand()
      ? undefined
      : hshClosesOn(hshCheck(), page.tender()?.responseDeadlineDatetime);
  const hshUrl = () => page.tender()?.hshUrl ?? undefined;
  // What the latest download couldn't load (hsh ui-surface H4), but while the
  // download's own notice lists it.
  const notLoaded = createMemo(() =>
    notLoadedLines(page.tender(), page.notice())
  );

  // Download bids (hsh rules § downloading quotes), at once, as the tenders
  // prototype has it. A refusal shows in the band, with Health Supply Hub's
  // own words under it.
  const canViewQuotes = () => hasPermission('TENDER_QUOTE_QUERY');
  const downloadShown = () =>
    showsDownloadAction(status(), page.tender()?.advertisingRoute, uploaded(), {
      mutate: canMutate(),
      viewQuotes: canViewQuotes(),
    });
  const locked = () => downloadLocked(status(), stage());
  const [downloading, setDownloading] = createSignal(false);
  const [downloadError, setDownloadError] = createSignal<{
    message: string;
    detail?: string;
  }>();
  // After a download that got no answer, the status the tender had when it
  // was pressed, until reading it again shows whether the download finished
  // (frontend/REVIEW.md › a save with an unknown outcome).
  const [lostAt, setLostAt] = createSignal<TenderStatus>();
  createEffect(
    on(
      status,
      now => {
        const before = lostAt();
        if (!before || now === before) return;
        setLostAt(undefined);
        if (lostDownloadLanded(before, now)) openEvaluate();
      },
      { defer: true }
    )
  );
  const download = async () => {
    if (downloading() || locked()) return;
    const before = status();
    setLostAt(undefined);
    setDownloading(true);
    setDownloadError(undefined);
    const result = await graphqlFetch(DownloadTenderQuotesFromHsh, {
      storeId: page.storeId,
      input: { id: page.tenderId },
      timezoneOffset: browserTimezoneOffsetHours(),
    });
    setDownloading(false);
    const outcome = downloadOutcome(result);
    if (outcome.kind === 'none') {
      // It may have finished on the server: read the tender and its
      // suppliers again, and open Evaluate if it moved the tender there.
      setLostAt(before);
      page.refetch();
      void refetchSuppliers();
      return;
    }
    if (outcome.kind === 'refused') {
      setDownloadError(outcome);
      return;
    }
    page.setNotice(outcome.notice);
    page.refetch();
    void refetchSuppliers();
    if (outcome.openEvaluate) openEvaluate();
  };

  // With no supplier listed, the route's page takes the table's place
  // (DataTable's emptyPage): the stage's heading and line on Health Supply
  // Hub, with the dates card and Confirm tender under them; sending it
  // yourself, what to do, with the arrow on Add suppliers. The table's
  // toolbar stays mounted, so Add suppliers keeps its place when the first
  // supplier arrives, and focus goes back to it when its window closes.
  const emptyPage = (): { heading: string; line: JSX.Element } | undefined => {
    if (hshPage()) {
      return {
        heading: t(HSH_STAGE_TEXT[stage()].heading),
        line: withEmphasis(
          hshStageLine(stage(), downloadShown()),
          { download: downloadLabel() },
          'tender-source-stage-line-button'
        ),
      };
    }
    if (yourselfPage())
      return {
        heading: t(
          direct()
            ? 'tender.sourcing.yourself-heading-direct'
            : 'tender.sourcing.yourself-heading'
        ),
        line: yourselfLine(direct()),
      };
    return undefined;
  };

  const routeLine = () => (
    <Show when={lineShown() && sendRoute()}>
      {shown => (
        <RouteLine
          route={shown()}
          change={change()}
          onChange={() => setRouteWindowOpen(true)}
        />
      )}
    </Show>
  );

  const toolbarActions = () => (
    <div class={styles.toolbarActions}>
      {/* Once suppliers are listed, Download bids sits with the list's
          actions, outlined, as the tenders prototype has it: downloading
          again loads only what is new. */}
      <Show when={downloadShown() && !noSuppliers()}>
        <Button
          variant="secondary"
          icon={<DownloadIcon />}
          disabled={locked()}
          loading={downloading()}
          aria-describedby={locked() ? DOWNLOAD_REASON_ID : undefined}
          data-testid="tender-suppliers-download"
          onClick={() => void download()}
        >
          {downloadLabel()}
        </Button>
        <Show when={downloadHint(locked(), closing())}>
          {hint => (
            <Text as="span" variant="bodySmall" id={DOWNLOAD_REASON_ID}>
              {hint()}
            </Text>
          )}
        </Show>
      </Show>
      <Show when={addAction().shown}>
        {/* The arrow hangs off the button, so it points at it whatever its
            label's length and wherever the toolbar wraps it. */}
        <span class={styles.addAnchor}>
          <Button
            icon={<PlusCircleIcon />}
            data-testid="tender-suppliers-add"
            disabled={!!addAction().disabledReason}
            aria-describedby={
              addAction().disabledReason ? ADD_REASON_ID : undefined
            }
            onClick={() => setAddOpen(true)}
          >
            {addAction().label}
          </Button>
          <Show when={yourselfPage()}>
            <AddSuppliersArrow />
          </Show>
        </span>
        {/* A disabled button can't show a tooltip or take focus, so
            its reason sits beside it as text. */}
        <Show when={addAction().disabledReason}>
          <Text as="span" variant="bodySmall" id={ADD_REASON_ID}>
            {addAction().disabledReason}
          </Text>
        </Show>
      </Show>
      <Show when={templateAction().shown}>
        <Button
          variant="secondary"
          data-testid="tender-suppliers-quote-template"
          onClick={openQuoteTemplate}
        >
          {templateAction().label}
        </Button>
      </Show>
    </div>
  );

  // The page with no supplier listed (emptyPage above): on Health Supply Hub
  // the stage's heading, line, dates card and step; sending it yourself, what
  // to do. In the table's place, under its toolbar.
  const stagePage = () => (
    <Show when={emptyPage()}>
      {pageText => (
        <Stack
          gap="sm"
          class={styles.emptyPage}
          data-arrow={yourselfPage() ? '' : undefined}
          data-stage={hshPage() ? '' : undefined}
          data-testid={
            hshPage() ? 'tender-source-hsh-page' : 'tender-source-yourself-page'
          }
        >
          <Show when={hshPage() && page.notice()}>
            {shown => (
              <div class={styles.pageNotice}>
                <PageNoticeAlert
                  notice={shown()}
                  onDismiss={() => page.setNotice(undefined)}
                  dismissible={!shown().keptOnStagePage}
                />
              </div>
            )}
          </Show>
          {/* Health Supply Hub's stage page leads the tab with its heading,
              as the tenders prototype draws it. */}
          <Text
            variant={hshPage() ? 'leadHeading' : 'heading'}
            level={2}
            ref={stageHeading}
            tabIndex={-1}
            data-testid="tender-source-stage-heading"
          >
            {pageText().heading}
          </Text>
          <Text data-testid="tender-source-stage-line">{pageText().line}</Text>
          <Show when={hshPage() && card()}>
            {shown => (
              <DatesCardView
                card={shown()}
                note={closingDateOnHshNote(page.tender())}
              />
            )}
          </Show>
          <Show
            when={
              hshPage() &&
              showsDeadlineWarning(deadlineStopsUpload(), canMutate())
            }
          >
            <div class={styles.stageNote} id={UPLOAD_REASON_ID}>
              <Alert severity="warning" testId="tender-source-deadline-passed">
                {t('tender.sourcing.upload-deadline-passed')}
              </Alert>
            </div>
          </Show>
          <Show when={hshPage() && stage() === 'planning' && confirmAction()}>
            {action => (
              <div>
                <Button
                  variant="primary"
                  data-testid={action().testId}
                  onClick={() => action().onPress()}
                >
                  {action().label}
                </Button>
              </div>
            )}
          </Show>
          <Show
            when={
              hshPage() &&
              stageUploads(stage()) &&
              showsUploadAction(
                status(),
                page.tender()?.advertisingRoute,
                canMutate(),
                hshUpload()
              )
            }
          >
            <div>
              <Button
                variant="primary"
                icon={<UploadIcon />}
                disabled={deadlineStopsUpload()}
                aria-describedby={
                  deadlineStopsUpload() ? UPLOAD_REASON_ID : undefined
                }
                data-testid="tender-source-upload"
                onClick={() => setUploadOpen(true)}
              >
                {t('tender.sourcing.upload-to-hsh')}
              </Button>
            </div>
          </Show>
          <Show when={hshPage() && stageShowsUploaded(stage())}>
            {/* Done, then the step: a greyed-out "Uploaded" with a tick,
                then, while the tender is a draft on HSH, a real link to its
                page there, in a new tab, where the user invites suppliers
                and publishes it; once it is published, Download bids,
                greyed out until the deadline with its reason under it. */}
            <HStack gap="sm" wrap justify="center">
              <UploadedToHshButton />
              <Show when={stageOpensHsh(stage()) && hshUrl()}>
                {href => (
                  <LinkButton
                    external
                    href={href()}
                    variant="primary"
                    icon={<ExternalLinkIcon />}
                    data-testid="tender-source-publish-on-hsh"
                  >
                    {t('tender.sourcing.open-on-hsh')}
                  </LinkButton>
                )}
              </Show>
              <Show
                when={
                  (stage() === 'waiting' || stage() === 'ready') &&
                  downloadShown()
                }
              >
                <Button
                  variant="primary"
                  icon={<DownloadIcon />}
                  disabled={locked()}
                  loading={downloading()}
                  aria-describedby={locked() ? DOWNLOAD_REASON_ID : undefined}
                  data-testid="tender-source-download"
                  onClick={() => void download()}
                >
                  {downloadLabel()}
                </Button>
              </Show>
            </HStack>
          </Show>
          <Show
            when={hshPage() && (stage() === 'waiting' || stage() === 'ready')}
          >
            <Show when={downloadHint(locked(), closing())}>
              {hint => (
                <Text
                  variant="bodySmall"
                  id={DOWNLOAD_REASON_ID}
                  data-testid="tender-source-download-reason"
                >
                  {hint()}
                </Text>
              )}
            </Show>
          </Show>
        </Stack>
      )}
    </Show>
  );

  return (
    <>
      <div class={styles.band}>
        <Show when={route()}>
          {row => (
            <>
              <Show when={row().kind === 'confirmed'}>
                {/* Who confirmed it, sending it yourself. On HSH the stage
                    page says what comes next, and Plan and the log say who
                    confirmed it. */}
                <Show when={sendRoute() !== 'HSH'}>
                  <Text data-testid="tender-source-confirmed-line">
                    {confirmedLine(
                      confirmedTender()?.confirmedBy?.username ?? '',
                      confirmedTender()?.confirmedDatetime
                        ? localisedDateTime(
                            confirmedTender()!.confirmedDatetime!
                          )
                        : ''
                    )}
                  </Text>
                </Show>
                <Show
                  when={showsReturnToPlanning(
                    status(),
                    canMutate(),
                    uploadStarted()
                  )}
                >
                  <Button
                    variant="secondary"
                    data-testid="tender-source-return-to-planning"
                    onClick={() => setReturnOpen(true)}
                  >
                    {t('tender.sourcing.return-to-planning')}
                  </Button>
                </Show>
              </Show>
              <Show when={row().kind === 'hsh'}>
                <HStack
                  gap="sm"
                  align="center"
                  wrap
                  data-testid="tender-source-hsh"
                >
                  <Show when={chip()}>
                    {current => (
                      <span data-testid="tender-source-hsh-chip">
                        <StatusChip
                          label={hshChipLabel(current())}
                          colour={hshChipColour(current())}
                        />
                      </span>
                    )}
                  </Show>
                  <Show when={closesOn()}>
                    {datetime => (
                      <Text as="span" data-testid="tender-source-hsh-closing">
                        {t('tender.sourcing.hsh-closes-on', {
                          datetime: localisedDateTime(datetime()),
                        })}
                      </Text>
                    )}
                  </Show>
                  {/* A real link to the tender's page on HSH, in a new tab.
                      Not while the stage page's own Open on Health Supply
                      Hub is the step, so it shows once. */}
                  <Show when={bandOpensHsh(hshPage(), stage()) && hshUrl()}>
                    {href => (
                      <LinkButton
                        external
                        href={href()}
                        variant="ghost"
                        size="small"
                        icon={<ExternalLinkIcon />}
                        data-testid="tender-source-open-in-hsh"
                      >
                        {t('tender.sourcing.open-on-hsh')}
                      </LinkButton>
                    )}
                  </Show>
                </HStack>
              </Show>
              <Show when={row().kind === 'sent'}>
                <span data-testid="tender-source-sent" class={styles.sent}>
                  <StatusChip
                    label={t('tender.sourcing.sent-to-suppliers')}
                    colour="var(--status-allocated)"
                  />
                  <Text>
                    {sentLine(
                      page.tender()?.advertisedDatetime
                        ? localisedDate(page.tender()!.advertisedDatetime!)
                        : '',
                      page.tender()?.responseDeadlineDatetime
                        ? localisedDateTime(
                            page.tender()!.responseDeadlineDatetime!
                          )
                        : '',
                      deadlinePassed(
                        page.tender()?.responseDeadlineDatetime,
                        now()
                      )
                    )}
                  </Text>
                </span>
              </Show>
            </>
          )}
        </Show>
        {/* The success message after confirming, uploading, marking as sent
            or downloading, on its own row above the filter bar, so the bar
            stays on one line; on Health Supply Hub's stage page it sits
            above the heading instead. */}
        <Show when={!hshPage() && page.notice()}>
          {shown => (
            <div class={styles.note}>
              <PageNoticeAlert
                notice={shown()}
                onDismiss={() => page.setNotice(undefined)}
              />
            </div>
          )}
        </Show>
        {/* What the latest download couldn't load, until a later download
            loads it: kept on the tender, so it shows each time the tab
            opens. */}
        <Show when={notLoaded().length > 0}>
          {/* A standing condition, so not announced (`announce={false}`,
              no live region): it is quiet page content that a screen reader
              reads when the user reaches it, not on every visit. The
              download's own notice is the alert when it happens. */}
          <div class={styles.note}>
            {/* Drawn as the download's notice is, which it outlasts. */}
            <Alert
              severity="warning"
              testId="tender-source-not-loaded"
              announce={false}
            >
              <strong>{t('tender.sourcing.hsh-not-loaded-heading')}</strong>
              <ul data-testid="tender-source-not-loaded-details">
                <For each={notLoaded()}>{line => <li>{line}</li>}</For>
              </ul>
            </Alert>
          </div>
        </Show>
        {/* The step note, the page's "To confirm" notice as Plan's and
            Items' are. */}
        <Show when={showsStepNote()}>
          <ToConfirmNotice
            sentence="tender.sourcing.to-confirm-suppliers"
            gaps={[]}
            class={styles.note}
            testId="tender-source-step-note"
          />
        </Show>
        <Show when={error()}>
          <Alert severity="error">{error()}</Alert>
        </Show>
        <Show when={downloadError()}>
          {refusal => (
            <Alert severity="error" testId="tender-source-download-error">
              <Stack gap="sm">
                <Text as="span">{refusal().message}</Text>
                <Show when={refusal().detail}>
                  {detail => <ErrorDetails detail={detail()} />}
                </Show>
              </Stack>
            </Alert>
          )}
        </Show>
        {/* Every row's Download is disabled for the same reason, so it is
            said once, here, and each button is described by it. */}
        <Show
          when={
            templateAction().shown &&
            suppliers().length > 0 &&
            rowTemplate().disabledReason
          }
        >
          {reason => (
            <div class={styles.note} id={ROW_TEMPLATE_REASON_ID}>
              <Alert severity="info" testId="tender-supplier-template-reason">
                {reason()}
              </Alert>
            </div>
          )}
        </Show>
      </div>

      <Switch
        fallback={
          <DataTable
            columns={columns()}
            rows={rows()}
            rowKey={r => r.id}
            loading={suppliersData.loading}
            sort={currentSort()}
            onSort={onSort}
            onRowClick={openSupplier}
            filters={
              <>
                {routeLine()}
                {/* Nothing to search on Health Supply Hub's stage page: no
                    supplier is listed until bids are downloaded. */}
                <Show when={!hshPage()}>
                  <SearchField
                    label={t('placeholder.search-by-name-or-code')}
                    placeholder={t('placeholder.search-by-name-or-code')}
                    debounceMs={0}
                    value={search()}
                    onSearch={setSearch}
                  />
                </Show>
                {toolbarActions()}
              </>
            }
            emptyTitle={suppliersEmptyState(suppliers().length).title}
            emptyMessage={suppliersEmptyState(suppliers().length).message}
            // The route's page in place of the table, header row included:
            // the list has never held a supplier (ui-standards › tables §
            // empty & loading). The toolbar stays, so Add suppliers keeps its
            // place.
            emptyPage={stagePage()}
            config={tableConfig.config()}
            setConfig={tableConfig.setConfig}
            enableSelection={changeSuppliers()}
            selectedIds={selectedIds()}
            onSelectionChange={setSelectedIds}
            selectionActions={
              <Show when={changeSuppliers()}>
                <Button
                  variant="danger"
                  icon={<TrashIcon />}
                  data-testid="tender-suppliers-remove"
                  loading={busy()}
                  disabled={removeBlocked(suppliers(), selectedIds()) || busy()}
                  aria-describedby={
                    removeBlocked(suppliers(), selectedIds())
                      ? REMOVE_REASON_ID
                      : undefined
                  }
                  onClick={() => setRemoveOpen(true)}
                >
                  {t('label.remove')}
                </Button>
                {/* A disabled button can't carry its reason itself, so it sits
                  beside the button as text the button is described by. */}
                <Show when={removeBlocked(suppliers(), selectedIds())}>
                  <Text as="span" variant="bodySmall" id={REMOVE_REASON_ID}>
                    {t('tender.sourcing.remove-disabled-reason')}
                  </Text>
                </Show>
              </Show>
            }
          />
        }
      >
        <Match when={asking()}>
          <RouteQuestion
            busy={choosing()}
            canChoose={canMutate()}
            onChoose={next =>
              void saveRoute(next, work =>
                page.saves.track(TAB_ROUTE_KEY, work)
              ).then(refused => setError(refused))
            }
          />
        </Match>
      </Switch>

      <Show when={removeOpen()}>
        <ConfirmDialog
          open
          title={t('label.remove')}
          icon={<TrashIcon />}
          message={removeQuestion(selectedIds().length)}
          confirmLabel={t('label.remove')}
          confirmVariant="danger"
          onClose={() => setRemoveOpen(false)}
          onConfirm={() => void remove()}
        />
      </Show>

      {/* Unkeyed: a re-read of the opened supplier keeps the open window and
          its draft, and the window closes once the supplier is gone. */}
      <Show when={openedRow()}>
        {row => (
          <SupplierWindow
            supplier={row()}
            storeId={page.storeId}
            tenderId={page.tenderId}
            status={status()}
            advertisingRoute={sendRoute()}
            responseDeadline={page.tender()?.responseDeadlineDatetime}
            tenderNumber={page.tender()?.number}
            lineCount={lineCount()}
            onClose={() => setOpenedId(undefined)}
            onSaved={() => void refetchSuppliers()}
            onQuotesLoaded={() => {
              void refetchSuppliers();
              page.refetch();
            }}
          />
        )}
      </Show>
      <Show when={templateOpen()}>
        <QuoteTemplateWindow
          suppliers={suppliers()}
          storeId={page.storeId}
          tenderId={page.tenderId}
          status={status()}
          onClose={() => setTemplateOpen(false)}
        />
      </Show>

      <Show when={routeWindowOpen() && sendRoute()}>
        {current => (
          <ChangeRouteWindow
            current={current()}
            suppliers={suppliers()}
            canConfirm={canConfirm()}
            onClose={() => setRouteWindowOpen(false)}
            onSave={saveRoute}
          />
        )}
      </Show>
      <Show when={uploadOpen()}>
        <UploadToHshWindow
          hshConnected={hshConnected() ?? false}
          lineCount={lineCount()}
          documentCount={gated(setup)?.documentCount}
          incoterm={confirmedTender()?.incoterm}
          onClose={() => setUploadOpen(false)}
        />
      </Show>
      <Show when={confirmOpen()}>
        <ConfirmTenderWindow
          onClose={() => setConfirmOpen(false)}
          onSourceGapListed={() => setListed(true)}
          onRejected={() => void refetchSuppliers()}
        />
      </Show>
      <Show when={returnOpen()}>
        <ReturnToPlanningWindow
          page={page}
          onClose={() => setReturnOpen(false)}
        />
      </Show>

      <AddSuppliersWindow
        open={addOpen()}
        onClose={() => setAddOpen(false)}
        storeId={page.storeId}
        tenderId={page.tenderId}
        direct={direct()}
        invitedNameIds={suppliers().map(row => row.supplier.id)}
        onInvited={() => {
          void refetchSuppliers();
          page.refetch();
        }}
      />
    </>
  );
};
