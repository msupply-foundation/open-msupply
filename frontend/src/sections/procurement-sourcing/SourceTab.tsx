import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  on,
  onCleanup,
  Match,
  Show,
  Switch,
  untrack,
  type Component,
} from 'solid-js';
import { useSearchParams } from '@solidjs/router';
import { localisedDate, localisedDateTime, t, tAround } from '@/intl';
import { createTableConfig } from '@/api/createTableConfig';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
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
import { Stack } from '@/ui/layout/Stack/Stack';
import { DownloadIcon, PlusCircleIcon, TrashIcon } from '@/ui/icons';
import { remToPx } from '@/ui/utils/rem';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { AddSuppliersWindow } from './AddSuppliersWindow';
import { ConfirmTenderWindow } from './ConfirmTenderWindow';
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
} from './SourceRoute';
import {
  asksRoute,
  confirmPlacement,
  datesCard,
  effectiveRoute,
  HSH_STAGE_TEXT,
  hshStage,
  routeChange,
  routeVariables,
  showsRouteLine,
  yourselfLine,
  type Route,
} from './routeChoice';
import { SupplierWindow } from './SupplierWindow';
import { ReturnToPlanningWindow } from './StatusMoveWindows';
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

// The tab's saves, for the header's save status (saveTracker.ts). The route
// chosen on the tab and Remove hold nothing once refused, so a re-read of the
// suppliers (which every answer to them starts) shows what is kept again. The
// Change route window holds its choice: its key is forgotten when it closes.
const SOURCE_TAB = 'source:tab';
const TAB_ROUTE_KEY = `${SOURCE_TAB}:route`;
const REMOVE_SUPPLIERS_KEY = `${SOURCE_TAB}:remove-suppliers`;
const ROUTE_WINDOW_KEY = 'source:route-window';

/**
 * The Source tab of the tender page (spec/procurement/sourcing ui-surface
 * SR1): the route row with Return to Planning at Confirmed, the step note, the
 * invited suppliers list with its search, counts, Add suppliers, Quote
 * template and Remove, and Confirm tender or Next: Evaluate in the page's
 * footer. A row opens the supplier window (SR3); Quote template opens its
 * window (SR6).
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
    return node ? routeRow(node.status) : undefined;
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

  /** Chooses or changes the route; the server removes the suppliers added
   * here when the tender moves onto HSH. Resolves to the server's reason when
   * it refuses, for the question to show on the tab and the Change window
   * inside itself, where the tab's alert would be behind the window. */
  const saveRoute = async (
    next: Route,
    saveKey: string
  ): Promise<string | undefined> => {
    setError(undefined);
    setChoosing(true);
    const result = await page.saves.track(
      saveKey,
      graphqlFetch(
        UpdateTenderAdvertisingRoute,
        routeVariables(page.storeId, page.tenderId, next)
      ),
      sent =>
        sent.kind === 'success' &&
        sent.data.updateTenderAdvertisingRoute.__typename !==
          'UpdateTenderAdvertisingRouteError'
    );
    setChoosing(false);
    if (result.kind !== 'success') return;
    const response = result.data.updateTenderAdvertisingRoute;
    const refused =
      response.__typename === 'UpdateTenderAdvertisingRouteError'
        ? response.error.description
        : undefined;
    if (!refused) setRouteWindowOpen(false);
    void refetchSuppliers();
    page.refetch();
    return refused;
  };

  const remove = async () => {
    setRemoveOpen(false);
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    const before = suppliers();
    const result = await page.saves.track(
      REMOVE_SUPPLIERS_KEY,
      graphqlFetch(DeleteTenderSuppliers, {
        storeId: page.storeId,
        ids: selectedIds(),
      }),
      sent =>
        sent.kind === 'success' &&
        !removeRefusals(sent.data.deleteTenderSuppliers, before).reason
    );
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
  const now = () => new Date();
  const stage = () =>
    hshStage(
      status(),
      deadlinePassed(page.tender()?.responseDeadlineDatetime, now())
    );
  const card = () => {
    const node = page.tender();
    return node && status() !== 'PLANNING' ? datesCard(node, now()) : undefined;
  };

  // With no supplier listed, the route's page takes the table's place
  // (DataTable's emptyPage): the stage's heading and line on Health Supply
  // Hub, with the dates card and Confirm tender under them; sending it
  // yourself, what to do, with the arrow on Add suppliers. The table's
  // toolbar stays mounted, so Add suppliers keeps its place when the first
  // supplier arrives, and focus goes back to it when its window closes.
  const emptyPage = () => {
    if (hshPage()) {
      const text = HSH_STAGE_TEXT[stage()];
      return { heading: t(text.heading), line: t(text.line) };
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

  return (
    <>
      <div class={styles.band}>
        <Show when={route()}>
          {row => (
            <>
              <Show when={row().kind === 'confirmed'}>
                <Text data-testid="tender-source-confirmed-line">
                  {confirmedLine(
                    confirmedTender()?.confirmedBy?.username ?? '',
                    confirmedTender()?.confirmedDatetime
                      ? localisedDateTime(confirmedTender()!.confirmedDatetime!)
                      : '',
                    sendRoute() ?? undefined
                  )}
                </Text>
                <Show when={showsReturnToPlanning(status(), canMutate())}>
                  <Button
                    variant="secondary"
                    data-testid="tender-source-return-to-planning"
                    onClick={() => setReturnOpen(true)}
                  >
                    {t('tender.sourcing.return-to-planning')}
                  </Button>
                </Show>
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
        {/* The step note; the success messages after confirming and marking
            as sent are at the top of the page body, as Mark as sent is
            pressed on any tab. */}
        <Show when={showsStepNote()}>
          <Alert
            severity="warning"
            appearance="line"
            class={styles.note}
            testId="tender-source-step-note"
          >
            {/* "Needed before you confirm: at least one invited supplier.",
                as Plan's and Items' notices read; the gap is a link to Add
                suppliers while it can be pressed. */}
            {tAround('tender.sourcing.needed-note', 'gaps')[0]}
            <Show
              when={addAction().shown && !addAction().disabledReason}
              fallback={t('tender.sourcing.needed-supplier')}
            >
              <InlineLinkButton
                onClick={() => setAddOpen(true)}
                testId="tender-source-gap-link-suppliers"
              >
                {t('tender.sourcing.needed-supplier')}
              </InlineLinkButton>
            </Show>
            {tAround('tender.sourcing.needed-note', 'gaps')[1]}
          </Alert>
        </Show>
        <Show when={error()}>
          <Alert severity="error">{error()}</Alert>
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
                <SearchField
                  label={t('placeholder.search-by-name-or-code')}
                  placeholder={t('placeholder.search-by-name-or-code')}
                  debounceMs={0}
                  value={search()}
                  onSearch={setSearch}
                />
                {toolbarActions()}
              </>
            }
            emptyTitle={suppliersEmptyState(suppliers().length).title}
            emptyMessage={suppliersEmptyState(suppliers().length).message}
            // The route's page in place of the table, header row included:
            // the list has never held a supplier (ui-standards › tables §
            // empty & loading). The toolbar stays, so Add suppliers keeps its
            // place.
            emptyPage={
              <Show when={emptyPage()}>
                {pageText => (
                  <Stack
                    gap="sm"
                    class={styles.emptyPage}
                    data-arrow={yourselfPage() ? '' : undefined}
                    data-testid={
                      hshPage()
                        ? 'tender-source-hsh-page'
                        : 'tender-source-yourself-page'
                    }
                  >
                    <Text variant="heading" level={2}>
                      {pageText().heading}
                    </Text>
                    <Text>{pageText().line}</Text>
                    <Show when={hshPage() && card()}>
                      {shown => <DatesCardView card={shown()} />}
                    </Show>
                    <Show
                      when={
                        hshPage() && stage() === 'planning' && confirmAction()
                      }
                    >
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
                  </Stack>
                )}
              </Show>
            }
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
              void saveRoute(next, TAB_ROUTE_KEY).then(refused =>
                setError(refused)
              )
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
            onClose={() => {
              setRouteWindowOpen(false);
              page.saves.discard(ROUTE_WINDOW_KEY);
            }}
            onSave={next => saveRoute(next, ROUTE_WINDOW_KEY)}
          />
        )}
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
