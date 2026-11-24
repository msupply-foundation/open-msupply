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
import { localisedDate, localisedDateTime, t, tAround } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import { Alert } from '@/ui/elements/feedback/Alert';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { StatusChip } from '@/ui/elements/feedback/StatusChip';
import { ToggleSwitch } from '@/ui/elements/inputs/ToggleSwitch';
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
import { PlusCircleIcon, TrashIcon } from '@/ui/icons';
import { remToPx } from '@/ui/utils/rem';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { AddSuppliersWindow } from './AddSuppliersWindow';
import { ConfirmTenderWindow } from './ConfirmTenderWindow';
import { QuoteTemplateWindow } from './QuoteTemplateWindow';
import { SupplierWindow } from './SupplierWindow';
import { ReturnToPlanningWindow } from './StatusMoveWindows';
import {
  showsSourceStepNote,
  sourceGapStillListed,
  sourceStepFlag,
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
  routeInput,
  routeRow,
  sentLine,
  showsCounts,
  showsEmptyState,
  shownSuppliers,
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
    page.setStepFlag(
      'source',
      sourceStepFlag(
        listed(),
        status() === 'PLANNING' && suppliers().length === 0
      )
    );
  });
  const showsStepNote = () =>
    loaded() && showsSourceStepNote(listed(), status(), suppliers().length);

  // Confirm tender is the page footer's main action while planning, and
  // Next: Evaluate from Responses Received; the bulk-action bar takes the
  // footer's place while rows are selected.
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  // One function each for the tab's life, so an equal action changes nothing.
  const openConfirm = () => setConfirmOpen(true);
  const openEvaluate = () => setSearchParams({ tab: 'evaluate' });
  createEffect(() =>
    page.setNextAction(
      'source',
      confirmTenderAction(
        page.tender()?.status,
        { mutate: canMutate(), confirm: canConfirm() },
        selectedIds().length > 0,
        openConfirm
      ) ??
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
      canMutate()
    );
  const lineCount = () => gated(setup)?.lineCount;
  const templateAction = () =>
    quoteTemplateAction(lineCount(), suppliers().length);

  const route = () => {
    const node = page.tender();
    return node
      ? routeRow(
          node.status,
          node.advertisingRoute,
          gated(setup)?.hshConnected ?? false,
          canMutate()
        )
      : undefined;
  };

  const confirmedTender = () => gated(setup)?.tender;

  const planningRow = () => {
    const row = route();
    return row?.kind === 'planning' ? row : undefined;
  };

  const changeRoute = async (on: boolean) => {
    setError(undefined);
    const result = await graphqlFetch(UpdateTenderAdvertisingRoute, {
      storeId: page.storeId,
      input: routeInput(page.tenderId, on),
    });
    if (result.kind !== 'success') return;
    const response = result.data.updateTenderAdvertisingRoute;
    if (response.__typename === 'UpdateTenderAdvertisingRouteError')
      setError(response.error.description);
    page.refetch();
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

  return (
    <>
      <div class={styles.band}>
        <Show when={route()}>
          {row => (
            <>
              <Show when={planningRow()}>
                {planning => (
                  <>
                    <Show when={planning().switchShown}>
                      <ToggleSwitch
                        label={t('tender.sourcing.use-hsh')}
                        checked={planning().switchOn}
                        disabled={!planning().switchEditable}
                        onChange={on => void changeRoute(on)}
                        testId="tender-source-route"
                      />
                    </Show>
                    <Show when={planning().showsOtherText}>
                      <Text
                        class={styles.routeText}
                        data-testid="tender-source-route-text"
                      >
                        {t('tender.sourcing.route-other')}
                      </Text>
                    </Show>
                  </>
                )}
              </Show>
              <Show when={row().kind === 'confirmed'}>
                <Text data-testid="tender-source-confirmed-line">
                  {confirmedLine(
                    confirmedTender()?.confirmedBy?.username ?? '',
                    confirmedTender()?.confirmedDatetime
                      ? localisedDateTime(confirmedTender()!.confirmedDatetime!)
                      : ''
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
      </div>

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
            <SearchField
              label={t('placeholder.search-by-name-or-code')}
              placeholder={t('placeholder.search-by-name-or-code')}
              debounceMs={0}
              value={search()}
              onSearch={setSearch}
            />
            <div class={styles.toolbarActions}>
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
          </>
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
