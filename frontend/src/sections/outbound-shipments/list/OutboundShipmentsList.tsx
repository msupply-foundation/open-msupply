import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '../../../api/graphql';
import { t, tPlural } from '../../../intl';
import { Page } from '../../../ui/layout/Page/Page';
import { Header } from '../../../ui/layout/Header/Header';
import { Breadcrumb } from '../../../ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '../../../ui/layout/Header/HeaderButtons';
import { ContentFooter } from '../../../ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '../../../ui/layout/ContentFooter/ContentFooterActions';
import { HStack } from '../../../ui/layout/Stack/HStack';
import { Button } from '../../../ui/elements/buttons/Button';
import { createAddAction } from '../../../ui/utils/keyActions';
import { hasPermission } from '../../../store/storeContext';
import { ALT_N } from '../../../ui/utils/shortcuts';
import {
  DataTable,
  type Column,
  type SortState,
} from '../../../ui/elements/table/DataTable';
import {
  CommentHeader,
  getCellDefinition,
} from '../../../ui/elements/table/tableHelpers';
import { remToPx } from '../../../ui/utils/rem';
import { createTableConfig } from '../../../api/createTableConfig';
import { StatusChip } from '../../../ui/elements/feedback/StatusChip';
import {
  ColourTagDot,
  ColourTagPicker,
} from '../../../ui/elements/selectors/ColourTag';
import { FilterBar } from '../../../ui/elements/selectors/FilterBar';
import { CloseIcon, PlusCircleIcon } from '../../../ui/icons';
import { useUrlQueryState } from '../../../list/urlQueryState';
import {
  DEFAULT_PAGE_SIZE,
  initialPageSize,
  rememberPageSize,
} from '../../../list/pageSize';
import { clampPageOffset, settledTotal } from '@/list/clampPageOffset';
import { stripEmpty } from '../../../typeHelpers';
import {
  OutboundShipments,
  type OutboundShipmentsVariables,
  type OutboundShipmentsResult,
} from './outboundShipments.generated';
import { UpdateOutboundShipment } from '../detail/outboundDetail.generated';
import { filterFields, type OutboundFilter } from './listFilters';
import {
  customFieldDefinitions,
  customFieldColumns,
  customFieldFilters,
  buildCustomFieldDynamicFilter,
  type CustomFieldFilterState,
} from '../../../domain/customFields';
import { isEditable, statusColour, statusLabel } from '../outboundStatus';
import { CustomerSearchModal } from './CustomerSearchModal';
import {
  DeleteShipmentsAction,
  DuplicateShipmentAction,
  ExportShipmentsAction,
} from './actions';

// The outbound-shipments list view (spec/outbound-shipments S1 +
// ui-standards/list-views): the standard list screen — filters (customer /
// status / number / reference / created / shipped), bulk delete + make-a-copy,
// CSV export, read-only rows de-emphasised. Composition mirrors the reference
// list (StocktakesList): URL-backed state, serialised resource source, library
// components only, no CSS.

type ShipmentRow = OutboundShipmentsResult['invoices']['nodes'][number];

type SortKey = NonNullable<OutboundShipmentsVariables['sort']>[number]['key'];

type OutboundListState = {
  filter: OutboundFilter;
  /**
   * Typed per-custom-field filter values → the dynamicFilter AST at query
   * time.
   */
  cf?: CustomFieldFilterState;
  sort?: OutboundShipmentsVariables['sort'];
  offset: number;
  first: number;
};

// Default sort: Number, descending (spec S1 § columns).
const DEFAULT_STATE: OutboundListState = {
  filter: {},
  sort: [{ key: 'invoiceNumber', desc: true }],
  offset: 0,
  first: DEFAULT_PAGE_SIZE,
};

const OutboundShipmentsList: Component = () => {
  const params = useParams<{ storeId: string }>();
  const navigate = useNavigate();
  const { query, setQuery } = useUrlQueryState<OutboundListState>({
    ...DEFAULT_STATE,
    first: initialPageSize(),
  });
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  const [createOpen, setCreateOpen] = createSignal(false);

  // Alt+N — this screen's add action (spec/keyboard KB-R2,
  // OMS-REG-KBD-01.14/.15). Declared by the SCREEN, once, for the two controls
  // that trigger it (the header button and the ghost button in the table's
  // empty slot); each carries `shortcut={ALT_N}` for its badge, neither owns
  // the action.
  // Without the permission, New shipment and Delete stay on screen, disabled,
  // with the reason (spec/ui-standards/validation.md § permission gating).
  const editReason = () =>
    hasPermission('OUTBOUND_SHIPMENT_MUTATE')
      ? undefined
      : t('messages.edit-outbound-shipments-not-allowed');

  createAddAction({
    name: 'button.new-shipment',
    run: () => setCreateOpen(true),
    disabledReason: editReason,
  });

  // Column config per breakpoint (kdd/table-state). Narrow viewports default
  // to card view and hide the columns the spec marks hidden-by-default
  // (Name keeps showing — it's the card's primary text).
  const tableConfig = createTableConfig({
    tableId: 'outbound-shipments',
    defaultConfig: {
      compact: {
        viewMode: 'card',
        columnVisibility: {
          theirReference: false,
          totalAfterTax: false,
        },
      },
    },
  });

  // Custom-field definitions for the outbound_shipment scope — shared
  // scope-keyed cache, read non-suspending. Empty ⇒ no custom-field
  // columns/filters.
  const cfReader = customFieldDefinitions('outbound_shipment');
  const cfDefs = () => cfReader.noSuspense();
  const cfFilters = createMemo(() => customFieldFilters(cfDefs()));
  const onCustomFieldChange = (cf: CustomFieldFilterState) => {
    setQuery({ ...query(), cf, offset: 0 });
    setSelectedIds([]);
  };

  // GraphQL variables from URL state. The type pin is NOT here: the query's
  // top-level `type` argument both selects the permission and overwrites
  // `filter.type` server-side, so a filter pin would be silently discarded
  // (contract.md § the list).
  const variables = createMemo<OutboundShipmentsVariables>(() => ({
    storeId: params.storeId,
    filter: {
      ...stripEmpty(query().filter),
      // Custom-field filters become the dynamicFilter AST (undefined = no-op).
      dynamicFilter: buildCustomFieldDynamicFilter(query().cf, cfDefs()),
    },
    sort: query().sort,
    page: { first: query().first, offset: query().offset },
  }));

  // Serialised resource source (kdd/solid-reactivity-pitfalls): equal query
  // content → no refetch; reads via `.latest` never suspend the section.
  const [data, { refetch }] = createResource(
    () => JSON.stringify(variables()),
    async serialised => {
      const vars = JSON.parse(serialised) as OutboundShipmentsVariables;
      const result = await graphqlFetch(OutboundShipments, vars);
      if (result.kind !== 'success') return undefined;
      // The offset rides with the data so a PAGE JUMP can blank the stale
      // page below.
      return { offset: vars.page?.offset ?? 0, invoices: result.data.invoices };
    }
  );

  // Keep the previous rows through filter/sort refetches (no flash —
  // kdd/state-management), but BLANK them on a page jump: a pager click must
  // never show the old page's rows as if they were the new page's (the shared
  // suites read the first row right after the click), and the DataTable's
  // spinner takes over until the page lands.
  const rows = () => {
    const latest = data.latest;
    if (!latest) return [];
    return latest.offset === query().offset ? latest.invoices.nodes : [];
  };
  const totalCount = () => data.latest?.invoices.totalCount ?? 0;

  // A bulk delete of the last page's rows leaves the offset past the new end
  // (src/list/clampPageOffset.ts, issue #1117).
  clampPageOffset({
    total: () => settledTotal(data, d => d.invoices.totalCount),
    offset: () => query().offset,
    pageSize: () => query().first,
    setOffset: offset => setQuery({ ...query(), offset }),
  });

  const currentSort = (): SortState<SortKey> | undefined => {
    const s = query().sort?.[0];
    return s ? { key: s.key, desc: s.desc ?? false } : undefined;
  };

  // Single-key server sort (OMS-REG-DIST-01.16 — the resolver honours only the
  // last key, so exactly one is ever sent).
  const onSort = (key: SortKey, desc: boolean) => {
    setQuery({ ...query(), sort: [{ key, desc }], offset: 0 });
  };

  const onFilterChange = (filter: OutboundFilter) => {
    setQuery({ ...query(), filter, offset: 0 });
    setSelectedIds([]);
  };

  const onDeleted = () => {
    setSelectedIds([]);
    void refetch();
  };

  const rowHref = (row: ShipmentRow) =>
    `/${params.storeId}/distribution/outbound-shipment/${row.id}`;
  const openRow = (row: ShipmentRow) => navigate(rowHref(row));

  // The row's colour swatch, editable in place while the shipment is editable
  // (spec S1 column 1 — same gate as all edits). Saved via
  // updateOutboundShipment; the list refetches so the row reflects it.
  const setRowColour = async (row: ShipmentRow, colour: string) => {
    const result = await graphqlFetch(UpdateOutboundShipment, {
      storeId: params.storeId,
      input: { id: row.id, colour },
    });
    if (result.kind === 'success') void refetch();
  };

  const columns = (): Column<ShipmentRow, SortKey>[] => [
    {
      // Customer name + the shipment's colour swatch (editable in place while
      // editable; a read-only dot otherwise).
      c: { key: 'otherPartyName' },
      sortKey: 'otherPartyName',
      header: () => t('label.name'),
      ...getCellDefinition('otherPartyName', {
        headerPosition: 'primary',
        wrapLines: 2,
      }),
      cell: info => {
        const row = info.row.original;
        return (
          <HStack gap="sm">
            <Show
              when={isEditable(row.status)}
              fallback={<ColourTagDot colour={row.colour ?? null} />}
            >
              <ColourTagPicker
                colour={row.colour ?? null}
                variant="row"
                onSelect={colour => void setRowColour(row, colour)}
              />
            </Show>
            <span>{row.otherPartyName}</span>
          </HStack>
        );
      },
    },
    {
      c: { key: 'status' },
      sortKey: 'status',
      header: () => t('label.status'),
      cell: info => {
        const status = info.getValue<ShipmentRow['status']>();
        return (
          <StatusChip
            label={statusLabel(status)}
            colour={statusColour(status)}
          />
        );
      },
      // Status has no cell-type preset (CELL_TYPES § Status is page-rendered),
      // so the width lives here — the same pair the inbound list uses, so the
      // two invoice lists' Status columns line up.
      meta: { headerPosition: 'badge' },
      size: remToPx(7.5),
      maxSize: remToPx(9.375),
    },
    {
      c: { key: 'invoiceNumber' },
      sortKey: 'invoiceNumber',
      header: () => t('label.number'),
      ...getCellDefinition('invoiceNumber'),
    },
    {
      c: { key: 'createdDatetime' },
      sortKey: 'createdDatetime',
      header: () => t('label.created'),
      ...getCellDefinition('createdDatetime'),
    },
    {
      // Reference is not sortable (ui-surface S1 columns table).
      c: { key: 'theirReference' },
      header: () => t('label.reference'),
      ...getCellDefinition('theirReference'),
    },
    {
      // Comment is the shared comment cell (bubble + hover popover, as the
      // inbound list renders it) — not sortable (ui-surface S1).
      c: { key: 'comment' },
      header: () => <CommentHeader />,
      ...getCellDefinition('comment'),
    },
    {
      // Shipment total after tax (nested under pricing) — an accessor column.
      c: {
        accessor: row => row.pricing.totalAfterTax,
        id: 'totalAfterTax',
      },
      header: () => t('label.total'),
      ...getCellDefinition('totalAfterTax'),
    },
    // Configured custom-field columns — not sortable; value chosen by kind.
    ...customFieldColumns<ShipmentRow, SortKey>(
      cfDefs(),
      row => row.customFields
    ),
  ];

  const crumbs = () => [{ label: t('outbound-shipments') }];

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
              data-testid="new-shipment-button"
              disabledReason={editReason()}
              onClick={() => setCreateOpen(true)}
            >
              {t('button.new-shipment')}
            </Button>
            <ExportShipmentsAction
              storeId={params.storeId}
              filter={() => variables().filter}
            />
          </HeaderButtons>
        </Header>
      }
      contentFooter={
        <Show when={selectedIds().length > 0}>
          <ContentFooter testId="actions-footer">
            <strong data-testid="selected-rows-count">
              {tPlural('label.items-selected', selectedIds().length)}
            </strong>
            {/* Always offered on a selection: whether a shipment can be
                deleted is the server's answer to the action, given when it is
                submitted (validation.md § actions; issue #1134). The batch is
                atomic, so a mixed selection deletes nothing and each refusal
                names its own cause. */}
            <DeleteShipmentsAction
              storeId={params.storeId}
              selectedIds={selectedIds}
              onDeleted={onDeleted}
              disabledReason={editReason()}
            />
            {/* Make a copy — single selection only (spec S1 bulk actions). */}
            <Show when={selectedIds().length === 1}>
              <DuplicateShipmentAction
                shipmentId={() => selectedIds()[0]!}
                number={() =>
                  rows().find(r => r.id === selectedIds()[0])?.invoiceNumber ??
                  0
                }
                customerName={() =>
                  rows().find(r => r.id === selectedIds()[0])?.otherPartyName ??
                  ''
                }
              />
            </Show>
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
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={row => row.id}
        // Filters live WITH the table, in its own toolbar — never the page
        // header (ui-standards § tables › toolbar, binding). State stays
        // page-owned and URL-backed; only the placement is the table's.
        filters={
          <FilterBar
            filters={filterFields()}
            filter={query().filter}
            onChange={onFilterChange}
            extra={{
              filters: cfFilters(),
              filter: query().cf ?? {},
              onChange: onCustomFieldChange,
            }}
          />
        }
        loading={data.loading}
        sort={currentSort()}
        onSort={onSort}
        onRowClick={openRow}
        rowHref={rowHref}
        // Read-only rows (SHIPPED+) take the disabled state
        // (OMS-REG-DIST-01.17); they stay clickable — row click still opens the
        // detail.
        rowState={row => (!isEditable(row.status) ? 'disabled' : undefined)}
        emptyMessage={t('error.no-outbound-shipments')}
        empty={
          <Button
            variant="ghost"
            shortcut={ALT_N}
            data-testid="nothing-here-create-button"
            disabledReason={editReason()}
            onClick={() => setCreateOpen(true)}
          >
            {t('button.create-a-new-one')}
          </Button>
        }
        enableSelection
        selectedIds={selectedIds()}
        onSelectionChange={setSelectedIds}
        config={tableConfig.config()}
        setConfig={tableConfig.setConfig}
        // Central-server admins (EDIT_CENTRAL_DATA) can promote their current
        // layout to the shared install-wide default; everyone else gets no
        // action (the gate is the app's, so the generic DataTable stays
        // agnostic). Gate + action both come off the config controller, and the
        // gate is reactive: undefined until central + permitted both hold.
        onSaveGlobalDefault={
          tableConfig.offerGlobalDefault()
            ? tableConfig.saveGlobalTableConfig
            : undefined
        }
        saveGlobalDefaultReason={tableConfig.globalDefaultReason()}
        // Pagination renders as an overlay INSIDE the table
        // (bottom-inline-end), matching the stocktakes list (kdd/table-state).
        // State stays page-owned / URL-backed.
        pagination={{
          offset: query().offset,
          pageSize: query().first,
          total: totalCount(),
          onOffsetChange: offset => setQuery({ ...query(), offset }),
          // The chosen size is remembered for the next visit (D106).
          onPageSizeChange: first => {
            rememberPageSize(first);
            setQuery({ ...query(), first, offset: 0 });
          },
        }}
      />
      <CustomerSearchModal
        open={createOpen()}
        onClose={() => setCreateOpen(false)}
      />
    </Page>
  );
};

export default OutboundShipmentsList;
