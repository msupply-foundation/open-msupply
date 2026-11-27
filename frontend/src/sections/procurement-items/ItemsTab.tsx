import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  on,
  onCleanup,
  Show,
  type Component,
} from 'solid-js';
import { useSearchParams } from '@solidjs/router';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { generateUUID } from '@/uuid';
import { saveBlob } from '@/platform/openDocument';
import { hasPermission } from '@/store/storeContext';
import { Button } from '@/ui/elements/buttons/Button';
import {
  MenuButton,
  type MenuButtonOption,
} from '@/ui/elements/buttons/MenuButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { FilterBar } from '@/ui/elements/selectors/FilterBar';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getNumberCell, getTextCell } from '@/ui/elements/table/tableHelpers';
import { Text } from '@/ui/elements/typography/Text';
import {
  CatalogueIcon,
  LockIcon,
  MenuLinesIcon,
  PlusCircleIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { remToPx } from '@/ui/utils/rem';
import { moveFocus } from '@/ui/elements/inputs/moveFocus';
import { smoothScrollOptions } from '@/ui/utils/createMediaQuery';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import { AddItemsChoices } from './AddItemsChoices';
import { DeleteLinesWindow } from './DeleteLinesWindow';
import { ImportItemsWindow } from './ImportItemsWindow';
import { importedMessage, templateCsv, type Added } from './importItems';
import { MasterListWindow } from './MasterListWindow';
import { MoveLinesWindow } from './MoveLinesWindow';
import { createItemsNextSource } from './itemsNextSource';
import { itemsFilterFields } from './itemsFilters';
import { ToConfirmNotice } from '../procurement/frame/ToConfirmNotice';
import { confirmedNotice } from '../procurement/frame/tenderDetails';
import {
  actedOn,
  arrivalFromConfirm,
  canChangeLines,
  deleteRefusals,
  dropLineNumber,
  dropPosition,
  duplicateBadge,
  emptyState,
  incompleteBadge,
  itemsGaps,
  itemsToConfirm,
  lineColumnValue,
  moveInput,
  moveOneTarget,
  rowWarning,
  selectionEnabled,
  showsAddChoices,
  showsAddItems,
  showsGapsNotice,
  showsGrip,
  showsLockedNotice,
  visibleLines,
  DEFAULT_FILTER,
  type AddChoice,
  type Direction,
  type ItemsFilter,
  type LineColumn,
  type TenderLine,
} from './itemsList';
import { saveTenderLine } from './lineSave';
import { neighbourId, type LineError, type LineSave } from './lineWindow';
import type { WindowOutcome } from './lineWindows';
import { TenderLineWindow } from './TenderLineWindow';
import {
  DeleteTenderLines,
  InsertTenderLine,
  MoveTenderLines,
  TenderItemHistory,
  TenderLines,
  UpdateTenderLine,
} from './tenderItems.generated';
import styles from './ItemsTab.module.css';

type Lines = { totalCount: number; nodes: TenderLine[] };

// What the tab's saves change, for the header's save status (saveTracker.ts).
// A window's key is forgotten when the window closes: its change was given
// up. A move or a delete changes the list, so a re-read of the list (or a
// move's answer, which is the whole list) shows what is kept again.
const LINE_SAVE_KEY = 'items:line';
const ITEMS_LIST = 'items:list';
const MOVE_SAVE_KEY = `${ITEMS_LIST}:move`;
const DELETE_SAVE_KEY = `${ITEMS_LIST}:delete`;

/** The id of Add items' reason while it is disabled. */
const ADD_REASON_ID = 'tender-items-add-reason';

/** How long the rows an import added stay marked. */
const MARK_MS = 4000;

/**
 * The Items tab of the tender page (spec/procurement/items ui-surface I1): the
 * tender's lines with their marks, the toolbar's search, Show and Add items,
 * the selection actions and their windows, and Next: Source in the page's
 * footer. With no lines yet, the ways to add items take the table's place.
 * Every change is saved as it is made.
 */
export const ItemsTab: Component = () => {
  const page = useTenderPage();
  const [search, setSearch] = useSearchParams<{
    tab?: string;
    gaps?: string;
  }>();
  const canMutate = () => hasPermission('TENDER_MUTATE');
  const status = () => page.tender()?.status ?? 'PLANNING';

  // Read without suspending: a move republishes the lines while rows are
  // selected and windows are open.
  const [data, { mutate, refetch }] = createResource(
    () => ({ storeId: page.storeId, tenderId: page.tenderId }),
    async (variables): Promise<Lines | undefined> => {
      const result = await page.saves.refresh(
        ITEMS_LIST,
        graphqlFetch(TenderLines, variables),
        read => read.kind === 'success'
      );
      return result.kind === 'success' ? result.data.tenderLines : undefined;
    }
  );
  // Leaving the tab drops a refusal shown under the list.
  onCleanup(() => page.saves.discard(ITEMS_LIST));
  const lines = (): TenderLine[] => gated(data)?.nodes ?? [];

  // Arriving from the Confirm window's Items link (`?gaps=1`) shows the
  // incomplete lines with the gaps listed.
  const arriving = search.gaps === '1';
  const [filter, setFilter] = createSignal<ItemsFilter>(
    arriving ? arrivalFromConfirm([]).filter : DEFAULT_FILTER
  );
  const shown = createMemo(() => visibleLines(lines(), filter()));

  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  const acted = createMemo(() => actedOn(selectedIds(), shown()));
  // A selected line that no longer exists drops out of the selection.
  createEffect(
    on(lines, current => {
      const ids = new Set(current.map(line => line.id));
      const kept = selectedIds().filter(id => ids.has(id));
      if (kept.length !== selectedIds().length) setSelectedIds(kept);
    })
  );

  // ── The line window ──────────────────────────────────────────────────────
  // The open window, on a line or, with none, on a new line. Each opening is
  // a new object, so it gets a fresh window, and its own id for a new line.
  const [lineWindow, setLineWindow] = createSignal<{ line?: TenderLine }>();
  const openLine = (lineId?: string) => {
    const line = lineId
      ? lines().find(candidate => candidate.id === lineId)
      : undefined;
    if (lineId && !line) return;
    setLineWindow({ line });
  };

  // The line window's item history. A failed read leaves the history out:
  // the window works without it, and Usage history says it couldn't be loaded
  // (ITM-11.13). So a failure doesn't open the unexpected-error dialog, whose
  // reload would throw away what's typed in the window. "Today", and so the
  // months the history covers, is the user's own.
  const loadHistory = async (itemId: string) => {
    const result = await graphqlFetch(
      TenderItemHistory,
      {
        storeId: page.storeId,
        itemId,
        timezoneOffset: browserTimezoneOffsetHours(),
      },
      { background: true }
    );
    return result.kind === 'success'
      ? result.data.tenderItemHistory
      : undefined;
  };

  // Saves the line window's line, then re-reads the list, so its numbers,
  // marks and the window's next line are the server's.
  const sendLine = (request: LineSave): Promise<WindowOutcome<LineError>> =>
    saveTenderLine(
      {
        refetch,
        refetchTender: page.refetch,
        send: async request => {
          if (request.kind === 'insert') {
            const result = await graphqlFetch(InsertTenderLine, {
              storeId: page.storeId,
              input: request.input,
            });
            return result.kind === 'success'
              ? result.data.insertTenderLine
              : undefined;
          }
          const result = await graphqlFetch(UpdateTenderLine, {
            storeId: page.storeId,
            input: request.input,
          });
          return result.kind === 'success'
            ? result.data.updateTenderLine
            : undefined;
        },
      },
      request
    );
  const saveLine = (request: LineSave): Promise<WindowOutcome<LineError>> =>
    page.saves.track(
      LINE_SAVE_KEY,
      sendLine(request),
      outcome => outcome.kind === 'done'
    );

  // ── Importing ──────────────────────────────────────────────────────────
  // The Import items window (I3), with a file when one was dropped on the
  // empty page, and after an import the message saying which lines were
  // added. The new rows are marked for a few seconds.
  const [importWindow, setImportWindow] = createSignal<{ file?: File }>();
  const [imported, setImported] = createSignal<string>();
  const [marked, setMarked] = createSignal<ReadonlySet<string>>(new Set());
  const openImport = (file?: File) => {
    setImported(undefined);
    setImportWindow({ file });
  };

  // The From a master list window (I5).
  const [masterListWindow, setMasterListWindow] = createSignal(false);

  // Add items' menu: each way to add, in the empty page's order.
  const addChoice = (choice: AddChoice) => {
    if (choice === 'spreadsheet') openImport();
    else if (choice === 'master-list') {
      setImported(undefined);
      setMasterListWindow(true);
    } else openLine();
  };
  const addOptions = (): MenuButtonOption<AddChoice>[] => [
    {
      value: 'spreadsheet',
      label: t('tender.items.add-from-spreadsheet'),
      icon: <UploadIcon />,
    },
    {
      value: 'master-list',
      label: t('tender.items.add-from-master-list'),
      icon: <CatalogueIcon />,
    },
    {
      value: 'one',
      label: t('tender.items.add-one-at-a-time'),
      icon: <PlusCircleIcon />,
    },
  ];
  // A signal, so the empty page's arrow follows a remounted button.
  const [addItemsButton, setAddItemsButton] = createSignal<HTMLButtonElement>();

  // Resolves to whether the file was saved, which the button that asked says.
  const downloadTemplate = () =>
    saveBlob(
      new Blob([templateCsv()], { type: 'text/csv;charset=utf-8;' }),
      `${t('filename.tender-items-import-template')}.csv`
    );

  let root: HTMLDivElement | undefined;
  let unmark: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(unmark));
  // The import answers only the lines it added, so the list is re-read for
  // their numbers and marks among the rest.
  const onImported = async (added: Added) => {
    setImportWindow(undefined);
    setMasterListWindow(false);
    setImported(importedMessage(added));
    await refetch();
    // The new lines are shown, whatever the list was narrowed to.
    if (!added.ids.every(id => shown().some(line => line.id === id)))
      setFilter(DEFAULT_FILTER);
    setMarked(new Set(added.ids));
    clearTimeout(unmark);
    unmark = setTimeout(() => setMarked(new Set<string>()), MARK_MS);
    const first = lines().find(line => line.lineNumber === added.first);
    if (first)
      requestAnimationFrame(() =>
        root
          ?.querySelector(`[data-row-key="${CSS.escape(first.id)}"]`)
          ?.scrollIntoView(smoothScrollOptions({ block: 'nearest' }))
      );
  };
  const rowMark = (line: TenderLine) =>
    marked().has(line.id) ? 'success' : rowWarning(line, status());

  createEffect(
    on(
      () => gated(data) !== undefined,
      loaded => {
        if (!loaded || !arriving) return;
        const lineId = arrivalFromConfirm(lines()).openLineId;
        if (lineId) openLine(lineId);
      }
    )
  );

  // The notice's link to the incomplete lines: shown on their own, and the
  // line opened when there is one, as arriving from the Confirm window's
  // Items link does.
  const showIncomplete = () => {
    const arrival = arrivalFromConfirm(lines());
    setFilter(arrival.filter);
    if (arrival.openLineId) openLine(arrival.openLineId);
  };

  // ── Gaps and Next: Source ────────────────────────────────────────────────
  // Next: Source is the page footer's main action, set while the tab is open.
  const gaps = () => itemsGaps(lines());
  const { listed } = createItemsNextSource({
    page,
    status,
    loaded: () => gated(data) !== undefined,
    gaps,
    selecting: () => selectedIds().length > 0,
    arriving,
    openSource: () => setSearch({ tab: 'source', gaps: undefined }),
  });

  // ── Moving and deleting ──────────────────────────────────────────────────
  // The lines a window acts on, held from when it opens so the window keeps
  // naming them while the list changes under it.
  const [moveWindow, setMoveWindow] = createSignal<TenderLine[]>();
  const [deleteWindow, setDeleteWindow] = createSignal<TenderLine[]>();
  const [moveRefusal, setMoveRefusal] = createSignal<string>();

  let saving = false;
  const moveTo = async (
    ids: readonly TenderLine[],
    lineNumber: number
  ): Promise<WindowOutcome<string>> => {
    if (saving) return { kind: 'failed' };
    saving = true;
    const result = await page.saves.track(
      MOVE_SAVE_KEY,
      graphqlFetch(MoveTenderLines, {
        storeId: page.storeId,
        input: moveInput(page.tenderId, ids, lineNumber),
      }),
      moved =>
        moved.kind === 'success' &&
        moved.data.moveTenderLines.__typename !== 'MoveTenderLinesError'
    );
    saving = false;
    if (result.kind !== 'success') return { kind: 'failed' };
    const response = result.data.moveTenderLines;
    if (response.__typename === 'MoveTenderLinesError')
      return { kind: 'refused', refusal: response.error.description };
    mutate({ totalCount: response.totalCount, nodes: response.nodes });
    page.saves.refreshed(ITEMS_LIST);
    return { kind: 'done' };
  };

  // A move outside a window shows its refusal under the table.
  const showRefusal = (outcome: WindowOutcome<string>) =>
    setMoveRefusal(outcome.kind === 'refused' ? outcome.refusal : undefined);

  // Move up and Move down are the keyboard's way to reorder (the grip is
  // pointer-only), so focus stays on the pressed button across a move, or
  // goes to the other one once the pressed one is disabled at an end.
  const moveButtons = moveFocus<Direction>({ up: 'down', down: 'up' });
  const MOVE_BUTTONS = 'selection';

  const moveOne = async (direction: Direction) => {
    const target = moveOneTarget(acted(), lines().length, direction);
    if (target === undefined) return;
    showRefusal(await moveTo(acted(), target));
    moveButtons.restore(MOVE_BUTTONS, direction);
  };

  const deleteLines = async (
    toDelete: readonly TenderLine[]
  ): Promise<WindowOutcome<string[]>> => {
    const ids = toDelete.map(line => line.id);
    const result = await page.saves.track(
      DELETE_SAVE_KEY,
      graphqlFetch(DeleteTenderLines, { storeId: page.storeId, ids }),
      deleted =>
        deleted.kind === 'success' &&
        deleteRefusals(deleted.data.deleteTenderLines).length === 0
    );
    if (result.kind !== 'success') return { kind: 'failed' };
    const refusals = deleteRefusals(result.data.deleteTenderLines);
    const deleted = new Set(
      result.data.deleteTenderLines
        .filter(outcome => outcome.response.__typename === 'DeleteResponse')
        .map(outcome => outcome.id)
    );
    setSelectedIds(selectedIds().filter(id => !deleted.has(id)));
    await refetch();
    return refusals.length > 0
      ? { kind: 'refused', refusal: refusals }
      : { kind: 'done' };
  };

  // ── Drag to reorder ──────────────────────────────────────────────────────
  const [dragging, setDragging] = createSignal<TenderLine>();
  const dropOn = async (target: TenderLine, event: DragEvent) => {
    const dragged = dragging();
    setDragging(undefined);
    if (!dragged) return;
    const row = (event.currentTarget as HTMLElement).closest('tr');
    const box = (
      row ?? (event.currentTarget as HTMLElement)
    ).getBoundingClientRect();
    const lineNumber = dropLineNumber(
      dragged,
      target,
      dropPosition(event.clientY, box.top, box.height)
    );
    if (lineNumber !== undefined)
      showRefusal(await moveTo([dragged], lineNumber));
  };

  // ── Columns ──────────────────────────────────────────────────────────────
  // A cut-short note shows its full text on hover.
  const noteCell = (column: LineColumn) => ({
    ...getTextCell<TenderLine>(),
    cell: (info: { row: { original: TenderLine } }) => {
      const text = String(lineColumnValue(info.row.original, column) ?? '');
      return <span title={text}>{text}</span>;
    },
  });

  // Each size is a floor the column keeps, so they are held to what the
  // values need: at 1440 px with the menu open, every column up to Product
  // specifications shows whole, and the two notes columns after it are a
  // scroll away.
  const columns: Column<TenderLine, never>[] = [
    {
      c: { key: 'lineNumber' },
      header: () => t('label.line-number'),
      ...getTextCell(),
      cell: info => {
        const line = info.row.original;
        return (
          <HStack
            gap="sm"
            align="center"
            onDragOver={event => {
              if (dragging()) event.preventDefault();
            }}
            onDrop={event => {
              event.preventDefault();
              void dropOn(line, event);
            }}
          >
            <Show when={showsGrip(status(), canMutate())}>
              <span
                class={styles.grip}
                draggable="true"
                title={t('reorder.drag-handle')}
                aria-hidden="true"
                data-testid="tender-line-grip"
                onClick={event => event.stopPropagation()}
                onDragStart={event => {
                  setDragging(line);
                  // A payload is required for Firefox to start the drag.
                  event.dataTransfer?.setData('text/plain', line.id);
                  if (event.dataTransfer)
                    event.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => setDragging(undefined)}
              >
                <MenuLinesIcon />
              </span>
            </Show>
            {line.lineNumber}
          </HStack>
        );
      },
      size: remToPx(6),
    },
    {
      c: {
        accessor: line => lineColumnValue(line, 'itemCode'),
        id: 'itemCode',
      },
      header: () => t('label.code'),
      ...getTextCell({ mono: true }),
      size: remToPx(8),
    },
    {
      c: {
        accessor: line => lineColumnValue(line, 'itemName'),
        id: 'itemName',
      },
      header: () => t('label.name'),
      ...getTextCell({ headerPosition: 'primary', wrapLines: 2 }),
      cell: info => {
        const line = info.row.original;
        return (
          <HStack gap="sm" wrap>
            <span>{lineColumnValue(line, 'itemName')}</span>
            <Show when={incompleteBadge(line, status())}>
              {label => (
                <StatusBadge
                  tone="warning"
                  label={label()}
                  testId="tender-line-incomplete"
                />
              )}
            </Show>
            <Show when={duplicateBadge(line)}>
              {label => (
                <StatusBadge
                  tone="neutral"
                  label={label()}
                  testId="tender-line-duplicate"
                />
              )}
            </Show>
          </HStack>
        );
      },
      size: remToPx(15),
    },
    {
      c: { key: 'numberOfPacks' },
      header: () => t('tender.items.packs'),
      ...getNumberCell(),
      size: remToPx(5.5),
    },
    {
      c: { key: 'packSize' },
      header: () => t('label.pack-size'),
      ...getNumberCell(),
      size: remToPx(5.5),
    },
    {
      c: { key: 'totalQuantity' },
      header: () => t('label.total-units'),
      ...getNumberCell(),
      size: remToPx(6.5),
    },
    {
      c: {
        accessor: line => lineColumnValue(line, 'unitName'),
        id: 'unitName',
      },
      header: () => t('label.unit'),
      ...getTextCell(),
      size: remToPx(5.5),
    },
    {
      c: {
        accessor: line => lineColumnValue(line, 'productSpecifications'),
        id: 'productSpecifications',
      },
      header: () => t('tender.items.product-specifications'),
      ...noteCell('productSpecifications'),
      size: remToPx(11),
    },
    {
      c: {
        accessor: line => lineColumnValue(line, 'supplyConditions'),
        id: 'supplyConditions',
      },
      header: () => t('tender.items.supply-conditions'),
      ...noteCell('supplyConditions'),
      size: remToPx(11),
    },
    {
      c: {
        accessor: line => lineColumnValue(line, 'internalComment'),
        id: 'internalComment',
      },
      header: () => t('tender.items.internal-comment'),
      ...noteCell('internalComment'),
      size: remToPx(11),
    },
  ];

  const empty = () => emptyState(lines(), shown());
  // The empty page, once the lines are read, in place of the table.
  const addChoices = () =>
    gated(data) !== undefined &&
    showsAddChoices(lines(), status(), canMutate());

  // Built once and handed to the table as the same nodes: the table reads the
  // prop to test it as well as to show it, and every read of inline JSX would
  // build the buttons again, leaving the move-focus registry holding a copy
  // that never reaches the page.
  const selectionActions = (
    <Show when={canChangeLines(status(), canMutate())}>
      <Button
        variant="secondary"
        ref={moveButtons.ref(MOVE_BUTTONS, 'up')}
        data-testid="tender-items-move-up"
        disabled={moveOneTarget(acted(), lines().length, 'up') === undefined}
        onClick={() => void moveOne('up')}
      >
        {t('table.move-up')}
      </Button>
      <Button
        variant="secondary"
        ref={moveButtons.ref(MOVE_BUTTONS, 'down')}
        data-testid="tender-items-move-down"
        disabled={moveOneTarget(acted(), lines().length, 'down') === undefined}
        onClick={() => void moveOne('down')}
      >
        {t('table.move-down')}
      </Button>
      <Button
        variant="secondary"
        data-testid="tender-items-move-to-line"
        disabled={acted().length === 0}
        onClick={() => setMoveWindow(acted())}
      >
        {t('tender.items.move-to-line')}
      </Button>
      <Button
        variant="secondary"
        icon={<TrashIcon />}
        data-testid="delete-lines-button"
        disabled={acted().length === 0}
        onClick={() => setDeleteWindow(acted())}
      >
        {t('button.delete')}
      </Button>
    </Show>
  );

  return (
    <Stack gap="md" class={styles.root} ref={root}>
      {/* The tender page's body is full-bleed for the table, so the notices
          take the body's edge padding themselves. */}
      <Show
        when={
          showsGapsNotice(listed(), status(), gaps()) ||
          showsLockedNotice(status())
        }
      >
        <ContentContainer size="wide" padded align="start">
          <Stack gap="sm">
            <Show when={showsGapsNotice(listed(), status(), gaps())}>
              <ToConfirmNotice
                {...itemsToConfirm(gaps(), {
                  canAdd: canChangeLines(status(), canMutate()),
                  onShowIncomplete: showIncomplete,
                  onAddItem: () => openLine(),
                })}
                testId="tender-items-gaps"
              />
            </Show>
            <Show when={showsLockedNotice(status())}>
              <Alert
                severity="neutral"
                icon={LockIcon}
                testId="tender-items-locked-notice"
              >
                {confirmedNotice(
                  'tender.items.confirmed-notice',
                  page.tender()
                )}
              </Alert>
            </Show>
          </Stack>
        </ContentContainer>
      </Show>

      <DataTable
        columns={columns}
        rows={shown()}
        rowKey={line => line.id}
        filters={
          <HStack justify="between" wrap class={styles.toolbar}>
            {/* With no lines there is nothing to filter: Add items alone,
                in the place it keeps once there are lines. */}
            <Show when={!addChoices()}>
              <FilterBar
                filters={itemsFilterFields()}
                filter={filter()}
                onChange={setFilter}
              />
            </Show>
            <HStack gap="sm" class={styles.toolbarActions}>
              <Show when={imported()}>
                {message => (
                  <Alert
                    severity="success"
                    compact
                    testId="tender-items-imported"
                  >
                    {message()}
                  </Alert>
                )}
              </Show>
              {/* A disabled button can't carry its reason itself, so it sits
                  beside the button as text the button is described by. */}
              <Show
                when={
                  showsAddItems(status(), canMutate()) &&
                  !canChangeLines(status(), canMutate())
                }
              >
                <Text
                  as="span"
                  variant="bodySmall"
                  id={ADD_REASON_ID}
                  data-testid="tender-items-add-disabled-reason"
                >
                  {t('tender.items.add-disabled-reason')}
                </Text>
              </Show>
              <Show when={showsAddItems(status(), canMutate())}>
                <MenuButton
                  label={t('tender.items.add-items')}
                  icon={<PlusCircleIcon />}
                  options={addOptions()}
                  disabled={!canChangeLines(status(), canMutate())}
                  describedBy={
                    canChangeLines(status(), canMutate())
                      ? undefined
                      : ADD_REASON_ID
                  }
                  testId="tender-items-add"
                  triggerRef={element => setAddItemsButton(element)}
                  onSelect={addChoice}
                />
              </Show>
            </HStack>
          </HStack>
        }
        emptyPage={
          <Show when={addChoices()}>
            <AddItemsChoices
              addItems={addItemsButton}
              downloadTemplate={downloadTemplate}
              onFileDropped={openImport}
            />
          </Show>
        }
        loading={data.loading}
        onRowClick={line => openLine(line.id)}
        rowTint={rowMark}
        rowAccent={rowMark}
        emptyTitle={
          empty() === 'noItems'
            ? t('tender.items.empty')
            : t('tender.items.no-matches')
        }
        emptyMessage=""
        enableSelection={selectionEnabled(status(), canMutate())}
        selectedIds={selectedIds()}
        onSelectionChange={setSelectedIds}
        selectionActions={selectionActions}
      />

      <Show when={moveRefusal()}>
        {reason => (
          <ContentContainer size="wide" padded align="start">
            <Alert severity="error">{reason()}</Alert>
          </ContentContainer>
        )}
      </Show>

      <Show when={moveWindow()}>
        {movingLines => (
          <MoveLinesWindow
            lines={movingLines()}
            lineCount={lines().length}
            onMove={lineNumber => moveTo(movingLines(), lineNumber)}
            onClose={() => {
              setMoveWindow(undefined);
              page.saves.discard(MOVE_SAVE_KEY);
            }}
          />
        )}
      </Show>
      <Show when={lineWindow()} keyed>
        {opened => (
          <TenderLineWindow
            storeId={page.storeId}
            tenderId={page.tenderId}
            line={opened.line}
            createLineId={generateUUID}
            lineCount={() => lines().length}
            loadHistory={loadHistory}
            status={status}
            canMutate={canMutate}
            neighbour={(lineId, direction) =>
              neighbourId(shown(), lineId, direction)
            }
            lineById={id => lines().find(line => line.id === id)}
            save={saveLine}
            onClose={() => {
              setLineWindow(undefined);
              page.saves.discard(LINE_SAVE_KEY);
            }}
          />
        )}
      </Show>
      <Show when={importWindow()} keyed>
        {opened => (
          <ImportItemsWindow
            file={opened.file}
            storeId={page.storeId}
            tenderId={page.tenderId}
            lines={lines}
            downloadTemplate={downloadTemplate}
            onImported={added => void onImported(added)}
            refetch={refetch}
            refetchTender={page.refetch}
            onClose={() => setImportWindow(undefined)}
          />
        )}
      </Show>
      <Show when={masterListWindow()}>
        <MasterListWindow
          storeId={page.storeId}
          tenderId={page.tenderId}
          lines={lines}
          onAdded={added => void onImported(added)}
          refetch={refetch}
          refetchTender={page.refetch}
          onClose={() => setMasterListWindow(false)}
        />
      </Show>
      <Show when={deleteWindow()}>
        {deletingLines => (
          <DeleteLinesWindow
            lines={deletingLines()}
            onDelete={() => deleteLines(deletingLines())}
            onClose={() => {
              setDeleteWindow(undefined);
              page.saves.discard(DELETE_SAVE_KEY);
            }}
          />
        )}
      </Show>
    </Stack>
  );
};
