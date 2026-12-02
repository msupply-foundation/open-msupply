import {
  createMemo,
  createResource,
  createSignal,
  onCleanup,
  Show,
} from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { HeaderButtons } from '@/ui/layout/Header/HeaderButtons';
import { ContentFooter } from '@/ui/layout/ContentFooter/ContentFooter';
import { ContentFooterActions } from '@/ui/layout/ContentFooter/ContentFooterActions';
import { ContentFooterMessage } from '@/ui/layout/ContentFooter/ContentFooterMessage';
import { createFlash } from '@/ui/utils/createFlash';
import { ARRIVAL_DELAY_MS } from '@/ui/utils/createArrivalFlash';
import { Button } from '@/ui/elements/buttons/Button';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import {
  DataTable,
  type Column,
  type SortState,
} from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getVolumeCell,
  getTextCell,
} from '@/ui/elements/table/tableHelpers';
import { getBooleanCell } from '@/ui/elements/table/BooleanCell';
import { remToPx } from '@/ui/utils/rem';
import { createTableConfig } from '@/api/createTableConfig';
import { FilterBar } from '@/ui/elements/selectors/FilterBar';
import { CloseIcon, PlusCircleIcon } from '@/ui/icons';
import { useUrlQueryState } from '@/list/urlQueryState';
import { initialPageSize, rememberPageSize } from '@/list/pageSize';
import { clampPageOffset, settledTotal } from '@/list/clampPageOffset';
import { getVolumeUsedPercentage } from '@/domain/location';
import { LocationsList as LocationsListQuery } from './locations.generated';
import type { LocationsListVariables } from './locations.generated';
import { filterFields, type LocationFilter } from './listFilters';
import {
  DEFAULT_STATE,
  buildListVariables,
  type LocationsListState,
} from './listState';
import { locationTypeLabel } from './locationTypeLabel';
import type { LocationRow } from './locationEdit';
import { LocationEditModal, type EditorState } from './LocationEditModal';
import { DeleteLocationsAction, ExportLocationsAction } from './actions';

// The locations list view (spec/locations S1) — the standard list screen,
// composed exactly like the reference vertical (stocktakes): data + URL-backed
// filter/sort/pagination state from the vertical, UI from the library
// components, no page CSS. Locations has NO detail screen: a row click opens
// the create/edit modal (S2), and the only bulk action is Delete (S3).

// Sortable columns are typed to the generated sort-field union — only name and
// code exist (OMS-REG-INV-01.17; kdd/type-safety).
type SortKey = NonNullable<LocationsListVariables['sort']>[number]['key'];

// The fullness column reads getVolumeUsedPercentage directly
// (OMS-REG-INV-01.31) — the SAME undefined-safe helper the volume-aware picker
// uses (one rule, domain/location/volume): no proportion when capacity is 0, or
// when stock is present but volumeUsed is 0 (a misleading "0%"). The proportion
// cell renders whatever it is handed, blank included.

const LocationsList: Component = () => {
  // storeId is guaranteed present: this section renders only inside
  // StoreGuardLayout, which requires a resolved store before routing. The
  // query is store-scoped server-side by it (OMS-REG-INV-01.36).
  const params = useParams<{ storeId: string }>();
  const { query, setQuery } = useUrlQueryState<LocationsListState>({
    ...DEFAULT_STATE,
    first: initialPageSize(),
  });
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  // The S2 modal's opening state — null closed, else create or the clicked
  // row. Mounted fresh per open (<Show> below), so the form seeds once.
  const [editor, setEditor] = createSignal<EditorState | null>(null);

  // Alt+N — this screen's add action (spec/keyboard KB-R2,
  // OMS-REG-KBD-01.14/.15). Declared by the SCREEN, once, for the two controls
  // that trigger it (the header button and the ghost button in the table's
  // empty slot); each carries `shortcut={ALT_N}` for its badge, neither owns
  // the action.
  createAddAction({
    name: 'label.new-location',
    run: () => setEditor({ mode: 'create' }),
  });

  // Column config (order/sizing/pinning/visibility), resolved default →
  // global → user and by breakpoint band (kdd/table-state). The spec hides no
  // column by default on narrow viewports (ui-surface S1 § columns), so only
  // the card-view default applies on COMPACT.
  const tableConfig = createTableConfig({
    tableId: 'locations',
    defaultConfig: {
      compact: {
        viewMode: 'card',
      },
    },
  });

  // GraphQL variables, derived straight from URL state + the store in the
  // path (listState.ts — OMS-REG-INV-01.36/OMS-REG-INV-01.19; stripEmpty drops
  // added-but-empty filter chips so the query carries only live filters).
  const variables = createMemo<LocationsListVariables>(() =>
    buildListVariables(query(), params.storeId)
  );

  // Global resource-style fetch (kdd/state-management): codegen output through
  // the single never-throwing query method; failures surface globally. The
  // resource SOURCE is the SERIALISED variables (a stable string), so states
  // with identical query content don't refetch (kdd/solid-reactivity-pitfalls).
  const [data, { refetch }] = createResource(
    () => JSON.stringify(variables()),
    async serialised => {
      const result = await graphqlFetch(
        LocationsListQuery,
        JSON.parse(serialised) as LocationsListVariables
      );
      if (result.kind !== 'success') return undefined;
      return result.data.locations;
    }
  );

  // Read `data.latest`, NOT `data()`: `.latest` never suspends, so the table
  // mounts immediately with its own loading treatment instead of blanking the
  // page into the router's fallback-less <Suspense> (kdd/solid-reactivity-
  // pitfalls § no remounts, rule 1).
  const rows = () => data.latest?.nodes ?? [];
  const totalCount = () => data.latest?.totalCount ?? 0;

  // A bulk delete of the last page's rows leaves the offset past the new end
  // (src/list/clampPageOffset.ts, issue #1117).
  clampPageOffset({
    total: () => settledTotal(data, page => page.totalCount),
    offset: () => query().offset,
    pageSize: () => query().first,
    setOffset: offset => setQuery({ ...query(), offset }),
  });

  const currentSort = (): SortState<SortKey> | undefined => {
    const s = query().sort?.[0];
    return s ? { key: s.key, desc: s.desc ?? false } : undefined;
  };

  // Clicking a sortable header: the DataTable computes the next direction and
  // hands back key + desc; record it as the GraphQL sort array, resetting to
  // the first page (OMS-REG-INV-01.17).
  const onSort = (key: SortKey, desc: boolean) => {
    setQuery({ ...query(), sort: [{ key, desc }], offset: 0 });
  };

  const onFilterChange = (filter: LocationFilter) => {
    setQuery({ ...query(), filter, offset: 0 });
    setSelectedIds([]);
  };

  // A save landed in the modal (create or edit): re-query so the list shows it
  // (kdd/state-management — refresh by direct call). A create is confirmed in
  // the footer, on Save and on Save & next alike — the dialog that made it is
  // gone or already blank for the next one (OMS-REG-INV-01.64).
  //
  // The chip lands a beat after the save, not with it. The save lands while
  // the dialog is still open, and a modal dialog hides the rest of the page
  // from a screen reader, so a message set then is never read. By the time it
  // shows, OK has closed the dialog. (Save & next keeps it open, so there the
  // chip is seen but not announced.)
  const added = createFlash<string>();
  // From the save until the chip has sunk back out (the slot's onGone).
  const [confirming, setConfirming] = createSignal(false);
  // From the save until the chip lands: the bar is mounted but not shown.
  const [awaiting, setAwaiting] = createSignal(false);
  let addHandle: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(addHandle));
  const onSaved = (outcome: 'created' | 'updated') => {
    void refetch();
    if (outcome !== 'created') return;
    clearTimeout(addHandle);
    setConfirming(true);
    setAwaiting(true);
    addHandle = setTimeout(() => {
      addHandle = undefined;
      setAwaiting(false);
      added.show(t('messages.location-added'));
    }, ARRIVAL_DELAY_MS);
  };
  // A chip that has gone ends the confirmation, unless another create's chip
  // is already on its way.
  const onChipGone = () => {
    if (addHandle === undefined) setConfirming(false);
  };
  // The footer is the bulk-action bar while rows are selected. It also shows
  // while a create is being confirmed: from the save, so the message slot (a
  // polite live region, which a screen reader only follows if it is already
  // mounted when the chip lands) is in the page first, until the chip has
  // sunk back out, so the exit plays instead of the bar vanishing under it.
  const footerShown = () => selectedIds().length > 0 || confirming();
  // Before the chip lands, a bar with nothing selected would be an empty
  // strip, so it stays out of view (still followed by a screen reader).
  const footerHidden = () =>
    selectedIds().length === 0 && awaiting() && added.value() === undefined;

  // Row click opens the edit modal — locations has no detail screen
  // (ui-surface S1 § layout).
  const openRow = (row: LocationRow) =>
    setEditor({ mode: 'edit', location: row });

  // Columns and crumbs are accessors: their text comes from t(), which must be
  // read in a reactive scope to re-translate on a language switch.
  const columns = (): Column<LocationRow, SortKey>[] => [
    {
      c: { key: 'code' },
      sortKey: 'code',
      header: () => t('label.code'),
      // The code cell type: monospace + the short-code width preset (a bare
      // helper carries no width, so the column would mis-size and resize badly
      // — docs/CELL_TYPES.md § Width model).
      ...getCellDefinition('code'),
    },
    {
      c: { key: 'name' },
      sortKey: 'name',
      header: () => t('label.name'),
      // The text (flex-sink) preset; card view: the name is the card's title.
      ...getCellDefinition('name', { headerPosition: 'primary' }),
    },
    {
      // Location type, shown as name + temperature range (ui-surface S1
      // column 3) — a computed accessor over the nested node.
      c: {
        accessor: row => locationTypeLabel(row.locationType),
        id: 'locationType',
      },
      header: () => t('label.location-type'),
      // No CELL_DEF key for this column, so the cell type is the explicit
      // helper and the width is set here (the sanctioned route for an uncommon
      // column — docs/CELL_TYPES.md); "Cold room (2 to 8°C)" needs the room.
      ...getTextCell(),
      size: remToPx(14),
    },
    {
      c: { key: 'volume' },
      header: () => t('label.volume'),
      // Width set at the call site: no CELL_DEF key, and the header
      // "Volume (m³)" is the binding constraint, not the value.
      ...getVolumeCell(),
      size: remToPx(7),
    },
    {
      // Fullness, read-only (OMS-REG-INV-01.30): the proportion bar cell
      // (registry "proportion cell (fullness bar)") over the percentage this
      // vertical's shared helper derives — blank where there is no proportion
      // to show (OMS-REG-INV-01.31). The `volumeUsed` key carries the cell
      // type + its width; the bar itself never suppresses anything.
      c: { accessor: getVolumeUsedPercentage, id: 'volumeUsed' },
      header: () => t('label.volume-used'),
      ...getCellDefinition('volumeUsed'),
    },
    {
      // The boolean flag cell (registry "boolean cell in a table"): a centred
      // dot when on hold, blank otherwise, the marker carrying the state's
      // accessible name (D8) — never a silent glyph.
      c: { key: 'onHold' },
      header: () => t('label.on-hold'),
      ...getBooleanCell({ display: 'dot', label: t('label.on-hold') }),
      size: remToPx(4),
    },
  ];

  const crumbs = () => [{ label: t('locations') }];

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
              data-testid="new-location-button"
              onClick={() => setEditor({ mode: 'create' })}
            >
              {t('label.new-location')}
            </Button>
            {/* Export the locations list (all pages of the current filter) as
                CSV or Excel (OMS-REG-INV-01.11). */}
            <ExportLocationsAction
              storeId={params.storeId}
              filter={() => query().filter}
            />
          </HeaderButtons>
        </Header>
      }
      contentFooter={
        // The bulk-action bar on an active selection: Delete is the one bulk
        // action (ui-surface S1 § layout), plus clear-selection. Otherwise
        // the bar holds only the create confirmation (footerShown above).
        <Show when={footerShown()}>
          <ContentFooter
            testId={selectedIds().length > 0 ? 'actions-footer' : undefined}
            visuallyHidden={footerHidden()}
          >
            <Show when={selectedIds().length > 0}>
              <strong data-testid="selected-rows-count">
                {selectedIds().length} {t('label.selected')}
              </strong>
              {/* Delete (confirm + per-location outcomes + in-use report). Two
                  separate callbacks: the action re-queries mid-flow so deleted
                  rows disappear, but clears the selection — which gates this
                  part of the footer, and with it the action's own dialog —
                  only once the interaction ends (issue #374). */}
              <DeleteLocationsAction
                storeId={params.storeId}
                selectedRows={() =>
                  rows().filter(row => selectedIds().includes(row.id))
                }
                refetchList={() => void refetch()}
                clearSelection={() => setSelectedIds([])}
              />
            </Show>
            <ContentFooterMessage
              message={added.value()}
              testId="create-success"
              onGone={onChipGone}
            />
            <Show when={selectedIds().length > 0}>
              <ContentFooterActions>
                <Button
                  variant="secondary"
                  icon={<CloseIcon />}
                  onClick={() => setSelectedIds([])}
                >
                  {t('label.clear-selection')}
                </Button>
              </ContentFooterActions>
            </Show>
          </ContentFooter>
        </Show>
      }
    >
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={r => r.id}
        // Filters live in the table's own toolbar (ui-standards § tables →
        // toolbar: never the page header), state stays URL-backed here.
        filters={
          <FilterBar
            filters={filterFields()}
            filter={query().filter}
            onChange={onFilterChange}
          />
        }
        loading={data.loading}
        sort={currentSort()}
        onSort={onSort}
        onRowClick={openRow}
        emptyMessage={t('error.no-locations')}
        // The empty state offers New location (ui-surface S1 § layout).
        empty={
          <Button
            variant="ghost"
            shortcut={ALT_N}
            data-testid="nothing-here-create-button"
            onClick={() => setEditor({ mode: 'create' })}
          >
            {t('button.create-a-new-one')}
          </Button>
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
        // Server-side pagination; the count reflects the full filtered set
        // (OMS-REG-INV-01.19). State stays page-owned/URL-backed.
        pagination={{
          offset: query().offset,
          pageSize: query().first,
          total: totalCount(),
          onOffsetChange: offset => setQuery({ ...query(), offset }),
          onPageSizeChange: first => {
            rememberPageSize(first);
            setQuery({ ...query(), first, offset: 0 });
          },
        }}
      />
      <Show when={editor()}>
        {opened => (
          <LocationEditModal
            storeId={params.storeId}
            editor={opened()}
            rows={rows}
            onClose={() => setEditor(null)}
            onSaved={onSaved}
          />
        )}
      </Show>
    </Page>
  );
};

export default LocationsList;
