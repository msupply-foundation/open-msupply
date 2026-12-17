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
import { createRowDrag } from '@/ui/elements/table/createRowDrag';
import { createLatestSaves } from '@/domain/debouncedEdit';
import type { LinesOutcome } from '@/domain/selection';
import { RowDragHandle } from '@/ui/elements/table/RowDragHandle';
import { getNumberCell, getTextCell } from '@/ui/elements/table/tableHelpers';
import { Text } from '@/ui/elements/typography/Text';
import { PlusCircleIcon, TrashIcon } from '@/ui/icons';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { remToPx } from '@/ui/utils/rem';
import { moveFocus } from '@/ui/elements/inputs/moveFocus';
import { smoothScrollOptions } from '@/ui/utils/createMediaQuery';
import { ContentContainer } from '@/ui/layout/ContentContainer/ContentContainer';
import { useTenderPage } from '../procurement/frame/TenderPageContext';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';
import { addChoiceIcon } from './addChoices';
import { AddItemsChoices } from './AddItemsChoices';
import { DeleteLinesWindow } from './DeleteLinesWindow';
import { ImportItemsWindow } from './ImportItemsWindow';
import { importedMessage, templateCsv, type Added } from './importItems';
import { MasterListWindow } from './MasterListWindow';
import { MoveLinesWindow } from './MoveLinesWindow';
import { createItemsNextSource } from './itemsNextSource';
import { itemsFilterFields } from './itemsFilters';
import { ToConfirmNotice } from '../procurement/frame/ToConfirmNotice';
import {
  actedOn,
  addItemsReason,
  arrivalFromConfirm,
  canChangeLines,
  deleteKept,
  deleteOutcome,
  dropIndexLineNumber,
  duplicateBadge,
  emptyState,
  incompleteBadge,
  itemsGaps,
  itemsToConfirm,
  lineColumnValue,
  linesAfterRead,
  moveAlert,
  moveInput,
  linesAsMoved,
  moveOneTarget,
  moveOneReason,
  moveToLineReason,
  deleteLinesReason,
  type LineMove,
  rowWarning,
  selectionEnabled,
  showsAddChoices,
  showsAddItems,
  showsGapsNotice,
  showsGrip,
  visibleLines,
  DEFAULT_FILTER,
  type AddChoice,
  type Direction,
  type ItemsFilter,
  type LineColumn,
  type MoveOutcome,
  type TenderLine,
} from './itemsList';
import { saveTenderLine } from './lineSave';
import { neighbourId, type LineError, type LineSave } from './lineWindow';
import { isDone, type WindowOutcome } from './lineWindows';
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

// The list's own changes, for the header's save status (saveTracker.ts): a
// move or a delete. The line, import and master list windows keep their own
// Save button instead. A re-read of the list (or a move's answer, which is
// the whole list) shows what is kept again.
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
  // Once the upload to HSH has started the tender can't go back to Planning
  const hshUploadStarted = () => !!page.tender()?.hshUploadStartedDatetime;

  // Read without suspending: a move republishes the lines while rows are
  // selected and windows are open.
  const [data, { mutate, refetch }] = createResource(
    () => ({ storeId: page.storeId, tenderId: page.tenderId }),
    async (variables, info): Promise<Lines | undefined> => {
      const result = await page.saves.refresh(
        ITEMS_LIST,
        graphqlFetch(TenderLines, variables),
        read => read.kind === 'success'
      );
      return linesAfterRead(
        result.kind === 'success' ? result.data.tenderLines : undefined,
        info.value,
        info.refetching !== false
      );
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
  // Move up and Move down show at once, worked out from the list as it shows;
  // of the presses still waiting to be sent, only the latest is (#2926).
  // The moves go one at a time with the drag's and the Move window's
  // (`moves.run`).
  const moves = createLatestSaves<LineMove>({
    keyOf: move => move.ids.join(','),
    send: move => sendLineMove(move),
  });
  const shown = createMemo(() =>
    visibleLines([...linesAsMoved(lines(), moves.choices())], filter())
  );
  /** While Move up or Move down is saving, the other lines' numbers wait on
   *  the server's answer, which may renumber them. */
  const numberWaits = (line: TenderLine): boolean => {
    const pending = moves.choices();
    return (
      pending.length > 0 && !pending.some(move => move.ids.includes(line.id))
    );
  };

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
  const saveLine = (request: LineSave): Promise<WindowOutcome<LineError>> =>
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
      icon: addChoiceIcon('spreadsheet'),
    },
    {
      value: 'master-list',
      label: t('tender.items.add-from-master-list'),
      icon: addChoiceIcon('master-list'),
    },
    {
      value: 'one',
      label: t('tender.items.add-one-at-a-time'),
      icon: addChoiceIcon('one'),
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

  // A signal, so a drag in progress ends when a move by the buttons or the
  // Move window starts.
  const [saving, setSaving] = createSignal(false);
  const sendMove = async (
    ids: readonly TenderLine[],
    lineNumber: number
  ): Promise<WindowOutcome<string>> => {
    const result = await graphqlFetch(MoveTenderLines, {
      storeId: page.storeId,
      input: moveInput(page.tenderId, ids, lineNumber),
    });
    if (result.kind !== 'success') return { kind: 'failed' };
    const response = result.data.moveTenderLines;
    if (response.__typename === 'MoveTenderLinesError')
      return { kind: 'refused', refusal: response.error.description };
    mutate({ totalCount: response.totalCount, nodes: response.nodes });
    page.saves.refreshed(ITEMS_LIST);
    return { kind: 'done' };
  };
  // The move may have landed with its answer lost, so the lines are read
  // again rather than kept: a next move works from the numbers the server
  // holds. Resolves whether the read worked; a failed one leaves the lines
  // shown as they are.
  const rereadAfterFailedMove = async (): Promise<boolean> => {
    const result = await page.saves.refresh(
      ITEMS_LIST,
      graphqlFetch(TenderLines, {
        storeId: page.storeId,
        tenderId: page.tenderId,
      }),
      read => read.kind === 'success'
    );
    if (result.kind !== 'success') return false;
    mutate(result.data.tenderLines);
    return true;
  };
  const moveTo = async (
    ids: readonly TenderLine[],
    lineNumber: number
  ): Promise<MoveOutcome> => {
    if (saving()) return { kind: 'failed', reread: false };
    setSaving(true);
    const moving = moves.run(() => sendMove(ids, lineNumber));
    await page.saves.track(MOVE_SAVE_KEY, moving.then(isDone));
    setSaving(false);
    const outcome = await moving;
    if (outcome.kind !== 'failed') return outcome;
    return { kind: 'failed', reread: await rereadAfterFailedMove() };
  };

  // A move outside a window shows its refusal, or that it failed, under the
  // table.
  const showRefusal = (outcome: MoveOutcome) =>
    setMoveRefusal(moveAlert(outcome));

  // Move up and Move down are the keyboard's way to reorder (the grip is
  // pointer-only), so focus stays on the pressed button across a move, or
  // goes to the other one once the pressed one is disabled at an end.
  const moveButtons = moveFocus<Direction>({ up: 'down', down: 'up' });
  const MOVE_BUTTONS = 'selection';

  // Move up and Move down: the line moves at once, and a press while it is
  // saving moves it on from where it shows.
  const moveOne = (direction: Direction) => {
    const acting = acted();
    const target = moveOneTarget(acting, lines().length, direction);
    if (target === undefined) return;
    setMoveRefusal(undefined);
    void page.saves.track(
      MOVE_SAVE_KEY,
      moves.save({ ids: acting.map(line => line.id), lineNumber: target })
    );
    moveButtons.restore(MOVE_BUTTONS, direction);
  };
  // Sends one Move up or Move down in its turn: the line to the number it was
  // last moved to, from where the server has it. A refusal or a failure shows
  // under the table, and the list goes back to the server's order.
  const sendLineMove = async (move: LineMove): Promise<boolean> => {
    const moving = lines().filter(line => move.ids.includes(line.id));
    if (moving.length === 0) return false;
    // Moved and moved back before it was sent: nothing to save.
    if (moving[0].lineNumber === move.lineNumber) return true;
    const outcome = await sendMove(moving, move.lineNumber);
    if (outcome.kind !== 'failed') {
      showRefusal(outcome);
      return outcome.kind === 'done';
    }
    showRefusal({ kind: 'failed', reread: await rereadAfterFailedMove() });
    return false;
  };

  // The server's answer, or undefined when the request didn't go through (the
  // error modal says why). Deleted lines leave the selection.
  const sendDelete = async (
    ids: string[]
  ): Promise<LinesOutcome | undefined> => {
    const result = await graphqlFetch(DeleteTenderLines, {
      storeId: page.storeId,
      ids,
    });
    if (result.kind !== 'success') return undefined;
    const deleted = new Set(
      result.data.deleteTenderLines
        .filter(outcome => outcome.response.__typename === 'DeleteResponse')
        .map(outcome => outcome.id)
    );
    setSelectedIds(selectedIds().filter(id => !deleted.has(id)));
    return deleteOutcome(result.data.deleteTenderLines);
  };
  // Re-reads the list before the window closes, so the deleted rows are gone
  // by the time it does.
  const deleteLines = async (ids: string[]): Promise<LinesOutcome> => {
    const deleting = sendDelete(ids);
    await page.saves.track(
      DELETE_SAVE_KEY,
      deleting.then(outcome => outcome !== undefined && deleteKept(outcome))
    );
    const outcome = await deleting;
    if (outcome === undefined) return { applied: 0 };
    await refetch();
    return outcome;
  };

  // ── Drag to reorder ──────────────────────────────────────────────────────
  // The grip drags its row through the rows shown, and the release moves the
  // line to where it was dropped: one save per drag.
  const drag = createRowDrag({
    keyAttribute: 'data-row-key',
    disabled: () => saving() || moves.choices().length > 0,
    onDrop: async (id, index) => {
      const lineNumber = dropIndexLineNumber(shown(), id, index);
      const dragged = shown().find(line => line.id === id);
      if (lineNumber === undefined || !dragged) return false;
      const outcome = await moveTo([dragged], lineNumber);
      showRefusal(outcome);
      return outcome.kind === 'done';
    },
  });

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
          <HStack gap="sm" align="center">
            <Show when={showsGrip(status(), canMutate())}>
              <RowDragHandle
                drag={drag}
                rowId={line.id}
                testId="tender-line-grip"
              />
            </Show>
            <span
              data-waits={numberWaits(line) ? '' : undefined}
              aria-busy={numberWaits(line) ? 'true' : undefined}
              class={styles.lineNumber}
            >
              {line.lineNumber}
            </span>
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
  // Why Move to line… is disabled: the selection is all hidden by the search,
  // or the lines it acts on are every line of the tender, counted against the
  // whole tender, not just the lines shown.
  const moveToLineBlock = () =>
    moveToLineReason(acted().length, selectedIds().length, lines().length);
  // Why Delete is disabled: the selection is all hidden by the search.
  const deleteBlock = () =>
    deleteLinesReason(acted().length, selectedIds().length);
  // Why Move up or Move down is disabled: the selected lines, hidden ones
  // included, tell several selected from a selection the search hides.
  const moveOneBlock = (direction: Direction) =>
    moveOneReason(acted(), selectedIds().length, lines().length, direction);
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
        disabledReason={moveOneBlock('up')}
        onClick={() => void moveOne('up')}
      >
        {t('table.move-up')}
      </Button>
      <Button
        variant="secondary"
        ref={moveButtons.ref(MOVE_BUTTONS, 'down')}
        data-testid="tender-items-move-down"
        disabled={moveOneTarget(acted(), lines().length, 'down') === undefined}
        disabledReason={moveOneBlock('down')}
        onClick={() => void moveOne('down')}
      >
        {t('table.move-down')}
      </Button>
      <Button
        variant="secondary"
        data-testid="tender-items-move-to-line"
        disabled={acted().length === 0 || moveToLineBlock() !== undefined}
        disabledReason={moveToLineBlock()}
        onClick={() => setMoveWindow(acted())}
      >
        {t('tender.items.move-to-line')}
      </Button>
      <Button
        variant="secondary"
        icon={<TrashIcon />}
        data-testid="delete-lines-button"
        disabled={acted().length === 0}
        disabledReason={deleteBlock()}
        onClick={() => setDeleteWindow(acted())}
      >
        {t('button.delete')}
      </Button>
    </Show>
  );

  return (
    <Stack gap="md" class={styles.root} ref={root}>
      {/* The tender page's body is full-bleed for the table, so the notice
          takes the body's edge padding itself. */}
      <Show when={showsGapsNotice(listed(), status(), gaps())}>
        <ContentContainer size="wide" padded align="start">
          <ToConfirmNotice
            {...itemsToConfirm(gaps(), {
              canAdd: canChangeLines(status(), canMutate()),
              onShowIncomplete: showIncomplete,
              onAddItem: () => openLine(),
            })}
            testId="tender-items-gaps"
          />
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
                  showsAddItems(status(), canMutate(), hshUploadStarted()) &&
                  !canChangeLines(status(), canMutate())
                }
              >
                <Text
                  as="span"
                  variant="bodySmall"
                  id={ADD_REASON_ID}
                  data-testid="tender-items-add-unlock-note"
                >
                  {t('tender.items.add-disabled-reason')}
                </Text>
              </Show>
              <Show
                when={showsAddItems(status(), canMutate(), hshUploadStarted())}
              >
                <MenuButton
                  label={t('tender.items.add-items')}
                  icon={<PlusCircleIcon />}
                  options={addOptions()}
                  disabled={!canChangeLines(status(), canMutate())}
                  disabledReason={addItemsReason(status(), canMutate())}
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
            onClose={() => setMoveWindow(undefined)}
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
            onClose={() => setLineWindow(undefined)}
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
            onDelete={deleteLines}
            onClose={() => setDeleteWindow(undefined)}
          />
        )}
      </Show>
    </Stack>
  );
};
