import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  on,
  onCleanup,
  Show,
  untrack,
  type Component,
} from 'solid-js';
import { useSearchParams } from '@solidjs/router';
import { Dynamic } from 'solid-js/web';
import { localisedDate, localisedDateTime, t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { LinkButton } from '@/ui/elements/buttons/LinkButton';
import { Alert } from '@/ui/elements/feedback/Alert';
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
import {
  CheckIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PlusCircleIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import { remToPx } from '@/ui/utils/rem';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { PageNoticeAlert } from '../procurement/frame/PageNoticeAlert';
import { ToConfirmNotice } from '../procurement/frame/ToConfirmNotice';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import { AddSuppliersWindow } from './AddSuppliersWindow';
import { ConfirmTenderWindow } from './ConfirmTenderWindow';
import { QuoteTemplateWindow } from './QuoteTemplateWindow';
import { RouteCards, RouteLineText, RouteWindow } from './RouteChoice';
import { SupplierWindow } from './SupplierWindow';
import { ReturnToPlanningWindow } from './StatusMoveWindows';
import { UploadToHshWindow } from './UploadToHshWindow';
import { FactList } from './FactList';
import {
  checkMovedTender,
  downloadHint,
  downloadLabel,
  downloadLocked,
  downloadOutcome,
  showsDownloadAction,
  hshChip,
  hshChipColour,
  hshChipLabel,
  hshClosesOn,
  hshStage,
  hshStageDates,
  hshStageHeading,
  hshStageLead,
  isUploadedToHsh,
  showsUploadAction,
} from './hsh';
import {
  CheckTenderOnHsh,
  DownloadTenderQuotesFromHsh,
} from './tenderHsh.generated';
import {
  sourceGap,
  sourceGapStillListed,
  sourceStepFlag,
  sourceStepNote,
} from './confirmWindow';
import { confirmTenderAction, showsReturnToPlanning } from './statusMoves';
import { confirmedNotice } from '../procurement/frame/tenderDetails';
import {
  addSuppliersAction,
  canChangeSuppliers,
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
  routeInput,
  routeLine,
  routeRow,
  sentLine,
  showsRouteChoice,
  showsCounts,
  showsEmptyState,
  shownSuppliers,
  type ChosenRoute,
  type InvitedSupplier,
  type SupplierColumn,
  type SupplierSort,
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
const TEMPLATE_REASON_ID = 'tender-suppliers-quote-template-reason';
const DOWNLOAD_REASON_ID = 'tender-source-download-reason';

/**
 * The Source tab of the tender page (spec/procurement/sourcing ui-surface
 * SR1), as the tenders prototype lays it out. With no route chosen it asks
 * how the tender is sent, a card for each route. Once chosen, the route line
 * ("Sending it yourself · Change") sits at the top until the tender is sent,
 * with Return to Planning at Confirmed, then the step note, and the invited
 * suppliers list with its search, counts, Add suppliers, Quote template and
 * Remove, and Confirm tender or Next: Evaluate in the page's footer. A row
 * opens the supplier window (SR3); Quote template opens its window (SR6).
 *
 * On the Health Supply Hub route (spec/procurement/hsh ui-surface H2) no one
 * is invited here, so while no supplier is listed the tab is the stage page:
 * a heading for the step ("Upload the tender to Health Supply Hub", "Waiting
 * for bids"), a line on what comes next, the dates card, and the step's
 * button under them: Confirm tender, Upload to Health Supply Hub (H3), or
 * Download bids, greyed out until the deadline. Once the tender is uploaded
 * the tab checks it on HSH each time it opens, which also finishes a stopped
 * publish. Download bids runs at once, as the tenders prototype has it: its
 * notice says what came and what didn't, and once bids have arrived the page
 * opens Evaluate. Suppliers who bid arrive with their bids, and the list then
 * takes the stage page's place, with Download bids in its toolbar.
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
  const uploaded = () => isUploadedToHsh(page.tender());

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
      const result = await graphqlFetch(TenderSuppliers, {
        storeId,
        tenderId,
      });
      return result.kind === 'success' &&
        result.data.tenderSuppliers.__typename === 'TenderSupplierConnector'
        ? result.data.tenderSuppliers.nodes
        : undefined;
    }
  );
  const suppliers = (): InvitedSupplier[] => gated(suppliersData) ?? [];

  // Where an uploaded tender has got to on HSH (hsh rules § checking HSH):
  // checked each time the tab opens, as the tab mounts on opening, and once
  // an upload completes. Read without suspending: the tab is open. A check
  // that finds the tender published moves it to Advertised, so the page's
  // tender is read again.
  const [hshCheckData] = createResource(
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
  createEffect(
    on(hshCheck, check => {
      if (
        checkMovedTender(
          check,
          untrack(() => page.tender()?.status)
        )
      )
        page.refetch();
    })
  );
  const loaded = () => gated(suppliersData) !== undefined;
  const choosingRoute = () => {
    const node = page.tender();
    return !!node && showsRouteChoice(node.status, node.advertisingRoute);
  };
  // The Health Supply Hub stage page, while no supplier is listed: until
  // bids are downloaded, on this route no one is invited here.
  const onStagePage = () =>
    page.tender()?.advertisingRoute === 'HSH' &&
    loaded() &&
    suppliers().length === 0;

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
  const gap = () =>
    sourceGap(status(), page.tender()?.advertisingRoute, suppliers().length);
  createEffect(() => {
    if (!loaded()) return;
    page.setStepFlag('source', sourceStepFlag(listed(), gap()));
  });
  const stepNote = () =>
    loaded() ? sourceStepNote(listed(), gap()) : undefined;

  // Confirm tender is the page footer's main action while planning, and
  // Next: Evaluate from Responses Received; the bulk-action bar takes the
  // footer's place while rows are selected.
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  // One function each for the tab's life, so an equal action changes nothing.
  const openConfirm = () => setConfirmOpen(true);
  const openEvaluate = () => setSearchParams({ tab: 'evaluate' });
  // On the Health Supply Hub stage page, and while the route is still to
  // choose, the step forward sits under the page's message instead (the
  // tenders prototype: one button, near what it acts on).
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
      onStagePage() || choosingRoute()
        ? undefined
        : (confirmAction() ??
            nextEvaluateAction(
              page.tender()?.status,
              selectedIds().length > 0,
              openEvaluate
            ))
    )
  );
  onCleanup(() => page.setNextAction('source', undefined));

  const [returnOpen, setReturnOpen] = createSignal(false);
  const [uploadOpen, setUploadOpen] = createSignal(false);

  const changeSuppliers = () =>
    canChangeSuppliers(status(), canMutate(), uploaded());
  const direct = () => page.tender()?.sourcingType === 'DIRECT_CONTRACTING';
  const addAction = () =>
    addSuppliersAction(
      status(),
      page.tender()?.sourcingType ?? 'COMPETITIVE',
      suppliers().length,
      canMutate(),
      page.tender()?.advertisingRoute
    );
  const lineCount = () => gated(setup)?.lineCount;
  const templateAction = () =>
    quoteTemplateAction(lineCount(), suppliers().length);

  const hshConnected = () => gated(setup)?.hshConnected ?? false;
  const route = () => {
    const node = page.tender();
    return node
      ? routeRow(node.status, node.advertisingRoute, uploaded())
      : undefined;
  };
  const line = () => {
    const node = page.tender();
    return node
      ? routeLine(
          node.status,
          node.advertisingRoute,
          uploaded(),
          hshConnected(),
          {
            mutate: canMutate(),
            confirm: canConfirm(),
          }
        )
      : undefined;
  };

  // Where the tender has got to on HSH: the stage page's heading, line and
  // dates, and a chip beside Open on Health Supply Hub when HSH couldn't be
  // read or holds it withdrawn or cancelled.
  const stage = () => {
    const node = page.tender();
    return node
      ? hshStage(node, uploaded(), hshCheck(), new Date())
      : undefined;
  };
  const chip = () => hshChip(hshCheck());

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
    hshWords?: string;
  }>();
  const download = async () => {
    if (downloading() || locked()) return;
    setDownloading(true);
    setDownloadError(undefined);
    const result = await graphqlFetch(DownloadTenderQuotesFromHsh, {
      storeId: page.storeId,
      input: { id: page.tenderId },
      timezoneOffset: browserTimezoneOffsetHours(),
    });
    setDownloading(false);
    const outcome = downloadOutcome(result);
    if (outcome.kind === 'none') return;
    if (outcome.kind === 'refused') {
      setDownloadError(outcome);
      return;
    }
    page.setNotice(outcome.notice);
    page.refetch();
    void refetchSuppliers();
    if (outcome.openEvaluate) openEvaluate();
  };
  const closesOn = () =>
    hshClosesOn(hshCheck(), page.tender()?.responseDeadlineDatetime);
  const hshUrl = () => page.tender()?.hshUrl ?? undefined;

  const confirmedTender = () => gated(setup)?.tender;

  // Choosing the route, from a card or the Change window. Choosing Health
  // Supply Hub removes the suppliers invited here, so the list is read again.
  const [routeOpen, setRouteOpen] = createSignal(false);
  const [routeSaving, setRouteSaving] = createSignal(false);
  const [routeError, setRouteError] = createSignal<string>();
  const chooseRoute = async (chosen: ChosenRoute) => {
    if (routeSaving()) return;
    setRouteSaving(true);
    setRouteError(undefined);
    const result = await graphqlFetch(UpdateTenderAdvertisingRoute, {
      storeId: page.storeId,
      input: routeInput(page.tenderId, chosen),
    });
    setRouteSaving(false);
    if (result.kind !== 'success') return;
    const response = result.data.updateTenderAdvertisingRoute;
    if (response.__typename === 'UpdateTenderAdvertisingRouteError') {
      setRouteError(response.error.description);
      if (!routeOpen()) setError(response.error.description);
      return;
    }
    setRouteOpen(false);
    page.refetch();
    void refetchSuppliers();
  };

  const remove = async () => {
    setRemoveOpen(false);
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    const before = suppliers();
    const result = await graphqlFetch(DeleteTenderSuppliers, {
      storeId: page.storeId,
      ids: selectedIds(),
    });
    setBusy(false);
    if (result.kind !== 'success') return;
    const refused = removeRefusals(result.data.deleteTenderSuppliers, before);
    if (refused.reason) setError(removeRefusalMessage(refused));
    setSelectedIds([]);
    void refetchSuppliers();
  };

  // The supplier whose window a row opened.
  const [openedId, setOpenedId] = createSignal<string>();
  const openedRow = () => openedSupplier(suppliers(), openedId());
  const openSupplier = (row: InvitedSupplier) => setOpenedId(row.id);
  const [templateOpen, setTemplateOpen] = createSignal(false);
  const openQuoteTemplate = () => setTemplateOpen(true);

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
      // H2): a supplier HSH added when its bids were downloaded.
      cell: info => (
        <span class={styles.name}>
          {info.row.original.supplier.name}
          <Show when={info.row.original.addedBy === 'HSH'}>
            <StatusBadge
              tone="info"
              label={t('tender.sourcing.from-hsh')}
              testId="tender-supplier-from-hsh"
            />
          </Show>
        </span>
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
  ];

  const noSuppliers = () => showsEmptyState(loaded(), suppliers().length);

  // The stage page's dates and its Download hint.
  const stageDates = () => {
    const node = page.tender();
    const current = stage();
    return node && current
      ? hshStageDates(current, node, hshCheck(), new Date())
      : [];
  };
  const closing = () =>
    hshCheck()?.closingDatetime ?? page.tender()?.responseDeadlineDatetime;

  return (
    <>
      <div class={styles.band}>
        <Show when={line()}>
          {current => (
            <RouteLineText
              line={current()}
              onChange={() => {
                setRouteError(undefined);
                setRouteOpen(true);
              }}
            />
          )}
        </Show>
        <Show when={route()}>
          {row => (
            <>
              <Show when={row().kind === 'confirmed'}>
                <Text data-testid="tender-source-confirmed-line">
                  {confirmedNotice(
                    'tender.sourcing.confirmed-line',
                    page.tender()
                  )}
                </Text>
              </Show>
              <Show
                when={
                  row().kind === 'confirmed' || row().kind === 'hsh-confirmed'
                }
              >
                <Show
                  when={showsReturnToPlanning(
                    status(),
                    canMutate(),
                    uploaded()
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
              <Show when={row().kind === 'hsh-uploaded'}>
                <span data-testid="tender-source-hsh" class={styles.sent}>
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
                      <Text data-testid="tender-source-hsh-closing">
                        {t('tender.sourcing.hsh-closes-on', {
                          datetime: localisedDateTime(datetime()),
                        })}
                      </Text>
                    )}
                  </Show>
                  {/* A real link to the tender's page on HSH, in a new
                      tab, drawn as the prototype's quiet button with an
                      arrow out of a box. */}
                  <Show when={hshUrl()}>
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
                </span>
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
                        new Date()
                      )
                    )}
                  </Text>
                </span>
              </Show>
            </>
          )}
        </Show>
        {/* The step note. The success message after confirming, uploading
            or marking as sent is in the page's own flow below: above the
            stage page's heading, or on its own row under the table's
            toolbar. */}
        {/* The page's "To confirm" notice, as Plan's and Items' are. */}
        <Show when={stepNote()}>
          {note => (
            <ToConfirmNotice
              sentence={note()}
              gaps={[]}
              class={styles.note}
              testId="tender-source-step-note"
            />
          )}
        </Show>
        <Show when={error()}>
          <Alert severity="error">{error()}</Alert>
        </Show>
        <Show when={downloadError()}>
          {refusal => (
            <Alert severity="error" testId="tender-source-download-error">
              {refusal().message}
              <Show when={refusal().hshWords}>
                {words => <Text variant="bodySmall">{words()}</Text>}
              </Show>
            </Alert>
          )}
        </Show>
      </div>

      {/* What just happened, above the page's heading, centred at the
          page's measure, as the tenders prototype has it (Ling, 2026-11-20:
          in a band under the steps it read as part of the frame). */}
      <Show when={(choosingRoute() || onStagePage()) && page.notice()}>
        {shown => (
          <div class={styles.sourceNotice}>
            <PageNoticeAlert
              notice={shown()}
              onDismiss={() => page.setNotice(undefined)}
            />
          </div>
        )}
      </Show>

      <Show when={choosingRoute()}>
        <RouteCards
          hshConnected={hshConnected()}
          canChoose={canMutate()}
          busy={routeSaving()}
          onChoose={chosen => void chooseRoute(chosen)}
        />
      </Show>

      {/* The Health Supply Hub stage page (hsh ui-surface H2), as the
          tenders prototype has it: the step's heading, what comes next, the
          dates suppliers see, and the step's one button under them. */}
      <Show when={!choosingRoute() && onStagePage() && stage()}>
        {current => (
          <div class={styles.stage} data-testid="tender-source-hsh-stage">
            <Text
              variant="heading"
              level={2}
              class={styles.stageHeading}
              data-testid="tender-source-hsh-heading"
            >
              {hshStageHeading(current())}
            </Text>
            <Text class={styles.stageLead} data-testid="tender-source-hsh-lead">
              {hshStageLead(current())}
            </Text>
            <Show when={stageDates().length > 0}>
              <FactList
                card
                facts={stageDates()}
                testId="tender-source-hsh-dates"
              />
            </Show>
            <div class={styles.stageActions}>
              <Show when={current() === 'planning' && confirmAction()}>
                {action => (
                  <Button
                    variant="primary"
                    icon={
                      action().icon ? (
                        <Dynamic component={action().icon} />
                      ) : undefined
                    }
                    data-testid={action().testId}
                    onClick={() => action().onPress()}
                  >
                    {action().label}
                  </Button>
                )}
              </Show>
              <Show
                when={showsUploadAction(
                  status(),
                  page.tender()?.advertisingRoute,
                  canMutate()
                )}
              >
                <Button
                  variant="primary"
                  icon={<UploadIcon />}
                  data-testid="tender-source-upload"
                  onClick={() => setUploadOpen(true)}
                >
                  {t('tender.sourcing.upload-to-hsh')}
                </Button>
              </Show>
              <Show when={current() === 'waiting' || current() === 'closed'}>
                {/* Done, then what comes next: a greyed-out "Uploaded"
                    with a tick, and Download bids, greyed out until the
                    deadline with its reason under it. */}
                <Button
                  variant="secondary"
                  icon={<CheckIcon />}
                  disabled
                  data-testid="tender-source-uploaded"
                >
                  {t('tender.sourcing.uploaded-button')}
                </Button>
                <Show when={downloadShown()}>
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
              </Show>
            </div>
            <Show
              when={
                (current() === 'waiting' || current() === 'closed') &&
                downloadHint(locked(), closing())
              }
            >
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
          </div>
        )}
      </Show>

      <Show when={!choosingRoute() && !onStagePage()}>
        <DataTable
          columns={columns()}
          rows={rows()}
          rowKey={r => r.id}
          loading={suppliersData.loading}
          sort={currentSort()}
          onSort={onSort}
          onRowClick={openSupplier}
          filters={
            <div class={styles.toolbarStack}>
              <div class={styles.toolbarRow}>
                <SearchField
                  label={t('placeholder.search-by-name-or-code')}
                  placeholder={t('placeholder.search-by-name-or-code')}
                  debounceMs={0}
                  value={search()}
                  onSearch={setSearch}
                />
                <div class={styles.toolbarActions}>
                  {/* Once suppliers are listed, Download bids sits with the
                      list's actions, outlined, as the tenders prototype has
                      it: downloading again loads only what is new. */}
                  <Show when={downloadShown()}>
                    <Button
                      variant="secondary"
                      icon={<DownloadIcon />}
                      disabled={locked()}
                      loading={downloading()}
                      aria-describedby={
                        locked() ? DOWNLOAD_REASON_ID : undefined
                      }
                      data-testid="tender-suppliers-download"
                      onClick={() => void download()}
                    >
                      {downloadLabel()}
                    </Button>
                    <Show when={downloadHint(locked(), closing())}>
                      {hint => (
                        <Text
                          as="span"
                          variant="bodySmall"
                          id={DOWNLOAD_REASON_ID}
                        >
                          {hint()}
                        </Text>
                      )}
                    </Show>
                  </Show>
                  <Show when={addAction().shown}>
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
                    {/* A disabled button can't show a tooltip or take focus, so
                    its reason sits beside it as text. */}
                    <Show when={addAction().disabledReason}>
                      <Text as="span" variant="bodySmall" id={ADD_REASON_ID}>
                        {addAction().disabledReason}
                      </Text>
                    </Show>
                  </Show>
                  <Button
                    variant="secondary"
                    data-testid="tender-suppliers-quote-template"
                    disabled={!!templateAction().disabledReason}
                    aria-describedby={
                      templateAction().disabledReason
                        ? TEMPLATE_REASON_ID
                        : undefined
                    }
                    onClick={openQuoteTemplate}
                  >
                    {templateAction().label}
                  </Button>
                  <Show when={templateAction().disabledReason}>
                    <Text as="span" variant="bodySmall" id={TEMPLATE_REASON_ID}>
                      {templateAction().disabledReason}
                    </Text>
                  </Show>
                </div>
              </div>
              {/* What just happened, on its own row between the toolbar and
                  the table, as the tenders prototype has it (Ling,
                  2026-11-20: in the toolbar it pushed the buttons onto a
                  second line). */}
              <Show when={page.notice()}>
                {shown => (
                  <PageNoticeAlert
                    notice={shown()}
                    onDismiss={() => page.setNotice(undefined)}
                  />
                )}
              </Show>
            </div>
          }
          emptyTitle={
            noSuppliers() ? t('tender.sourcing.empty-title') : undefined
          }
          emptyMessage={
            noSuppliers()
              ? t('tender.sourcing.empty-message')
              : t('tender.sourcing.no-suppliers-match')
          }
          empty={
            <Show when={noSuppliers() && addAction().shown}>
              <div class={styles.emptyAction}>
                <Button
                  variant="primary"
                  data-testid="nothing-here-create-button"
                  onClick={() => setAddOpen(true)}
                >
                  {addAction().label}
                </Button>
              </div>
            </Show>
          }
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
      </Show>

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
            route={page.tender()?.advertisingRoute ?? 'OTHER'}
            uploadedToHsh={uploaded()}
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

      <Show when={confirmOpen()}>
        <ConfirmTenderWindow
          onClose={() => setConfirmOpen(false)}
          onSourceGapListed={() => setListed(true)}
          onRejected={() => void refetchSuppliers()}
        />
      </Show>
      <Show when={uploadOpen()}>
        <UploadToHshWindow
          hshConnected={hshConnected()}
          lineCount={lineCount()}
          documentCount={gated(setup)?.documentCount}
          incoterm={confirmedTender()?.incoterm}
          onClose={() => setUploadOpen(false)}
        />
      </Show>
      <Show when={routeOpen()}>
        <RouteWindow
          current={page.tender()?.advertisingRoute}
          hshConnected={hshConnected()}
          isApprover={canConfirm()}
          invitedCount={
            suppliers().filter(row => row.addedBy === 'USER').length
          }
          saving={routeSaving()}
          error={routeError()}
          onSave={chosen => void chooseRoute(chosen)}
          onClose={() => setRouteOpen(false)}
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
