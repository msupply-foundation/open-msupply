import { t, tPlural } from '@/intl';
import type { LinesOutcome } from '@/domain/selection';
import type {
  NextAction,
  StepFlag,
} from '../procurement/frame/TenderPageContext';
import type { ToConfirmContent } from '../procurement/frame/toConfirm';
import type { WindowOutcome } from './lineWindows';
import type { TenderStatus } from '../procurement/frame/tenderSteps';
import type {
  MoveTenderLinesVariables,
  TenderLineRowFragment,
} from './tenderItems.generated';

// The Items tab's list as pure functions (spec/procurement/items rules and
// ui-surface I1): which lines show, the marks on a row, what the selection
// actions act on, where a move puts the lines, what holds up confirming, and
// the export's rows.

export type TenderLine = TenderLineRowFragment;

// ── Item details shown on a row (core rules § freezing) ─────────────────────

/**
 * The item details a row shows. The code is the item's current one; the name,
 * unit and product specifications are the line's own, which the server keeps
 * from confirmation on and follows the item record in Planning.
 */
export const shownItemDetails = (line: TenderLine) => ({
  code: line.itemCode,
  name: line.itemName,
  unit: line.unitName ?? '',
  specifications: line.productSpecifications ?? '',
});

// ── Columns ─────────────────────────────────────────────────────────────────

/** The line columns, in the order the table shows them (I1 § columns). */
export const LINE_COLUMNS = [
  'lineNumber',
  'itemCode',
  'itemName',
  'numberOfPacks',
  'packSize',
  'totalQuantity',
  'unitName',
  'productSpecifications',
  'supplyConditions',
  'internalComment',
] as const;
export type LineColumn = (typeof LINE_COLUMNS)[number];

/**
 * A row's value in one column. Packs and pack size are blank on a line asking
 * for a total quantity only, as is any value the line hasn't got.
 */
export const lineColumnValue = (
  line: TenderLine,
  column: LineColumn
): string | number | null => {
  const shown = shownItemDetails(line);
  switch (column) {
    case 'lineNumber':
      return line.lineNumber;
    case 'itemCode':
      return shown.code;
    case 'itemName':
      return shown.name;
    case 'numberOfPacks':
      return line.numberOfPacks;
    case 'packSize':
      return line.packSize;
    case 'totalQuantity':
      return line.totalQuantity;
    case 'unitName':
      return shown.unit;
    case 'productSpecifications':
      return shown.specifications;
    case 'supplyConditions':
      return line.supplyConditions ?? '';
    case 'internalComment':
      return line.internalComment ?? '';
  }
};

// ── Abilities by status (rules § editing by status) ─────────────────────────

/** Adding, deleting and moving lines are open in Planning only. */
export const canChangeLines = (
  status: TenderStatus,
  canMutate: boolean
): boolean => canMutate && status === 'PLANNING';

/** The selection column, and with it the selection actions. */
export const selectionEnabled = canChangeLines;

/** The drag grip in the Line cell. */
export const showsGrip = canChangeLines;

/**
 * Add items, in the toolbar for a user who can edit tenders, while items can
 * be added or the tender can still be returned to Planning to add them
 * (core ui-surface S5): enabled in Planning ({@link canChangeLines}), disabled
 * with its reason at Confirmed, and not shown once the tender is marked as
 * sent, or once its upload to Health Supply Hub has started, as neither can
 * go back to Planning (hsh rules § what HSH locks).
 */
export const showsAddItems = (
  status: TenderStatus,
  canMutate: boolean,
  hshUploadStarted = false
): boolean =>
  canMutate &&
  (status === 'PLANNING' || (status === 'CONFIRMED' && !hshUploadStarted));

/**
 * Add items' tooltip while it is shown disabled, at Confirmed: items are
 * locked (core S5). `undefined` wherever it can be pressed.
 */
export const addItemsReason = (
  status: TenderStatus,
  canMutate: boolean
): string | undefined =>
  showsAddItems(status, canMutate) && !canChangeLines(status, canMutate)
    ? t('tender.items.add-locked-hint')
    : undefined;

/**
 * The items list download, in the page's Export/Print: offered at every
 * status, and only once there is a line (rules § exporting the list).
 */
export const itemsDownloadDisabled = (lines: readonly TenderLine[]): boolean =>
  lines.length === 0;

/**
 * The items list download from the read of the tender's lines: `undefined`
 * while it is pending, `null` when it failed. A failed read leaves the
 * download disabled, as with no lines, and is the one that says so
 * (items ui-surface › exporting the list).
 */
export const itemsDownload = (
  read: readonly TenderLine[] | null | undefined
): { lines: readonly TenderLine[]; disabled: boolean; unread: boolean } => {
  const lines = read ?? [];
  return {
    lines,
    disabled: itemsDownloadDisabled(lines),
    unread: read === null,
  };
};

/** A way to add items, as Add items' menu offers it. */
export type AddChoice = 'spreadsheet' | 'master-list' | 'one';

/**
 * The empty page, the ways to add items in place of the table: while a
 * planning tender has no lines and the user can add them.
 */
export const showsAddChoices = (
  lines: readonly TenderLine[],
  status: TenderStatus,
  canMutate: boolean
): boolean => lines.length === 0 && canChangeLines(status, canMutate);

/** A drag carrying files from outside the page, not a row being dragged. */
export const carriesFiles = (
  transfer: Pick<DataTransfer, 'types'> | null
): boolean => !!transfer && transfer.types.includes('Files');

// ── Search and Show (rules § finding gaps and duplicates) ───────────────────

export const SHOW_OPTIONS = ['ALL', 'INCOMPLETE', 'DUPLICATE'] as const;
export type ShowOption = (typeof SHOW_OPTIONS)[number];

/**
 * The toolbar's filter: Code or name and Show, each a filter the user can add
 * to the bar and remove from it. `null`, or a filter not on the bar, is no
 * text and every line.
 */
export type ItemsFilter = {
  codeOrName?: string | null;
  show?: ShowOption | null;
};

export const DEFAULT_FILTER: ItemsFilter = { codeOrName: null, show: null };

export const showLabel = (show: ShowOption): string => {
  switch (show) {
    case 'ALL':
      return t('label.all-items');
    case 'INCOMPLETE':
      return t('tender.items.show-incomplete');
    case 'DUPLICATE':
      return t('tender.items.show-duplicates');
  }
};

/** Part of the item code or name, in any letter case. */
export const matchesCodeOrName = (line: TenderLine, text: string): boolean => {
  const needle = text.trim().toLocaleLowerCase();
  if (needle === '') return true;
  const shown = shownItemDetails(line);
  return (
    shown.code.toLocaleLowerCase().includes(needle) ||
    shown.name.toLocaleLowerCase().includes(needle)
  );
};

const matchesShow = (line: TenderLine, show: ShowOption): boolean => {
  switch (show) {
    case 'ALL':
      return true;
    case 'INCOMPLETE':
      return line.isIncomplete;
    case 'DUPLICATE':
      return line.isDuplicate;
  }
};

/** Lines in line-number order: the order the user set by moving them. */
export const inLineOrder = (lines: readonly TenderLine[]): TenderLine[] =>
  [...lines].sort((a, b) => a.lineNumber - b.lineNumber);

/** The lines the list shows, in line-number order. */
export const visibleLines = (
  lines: readonly TenderLine[],
  filter: ItemsFilter
): TenderLine[] =>
  inLineOrder(lines).filter(
    line =>
      matchesCodeOrName(line, filter.codeOrName ?? '') &&
      matchesShow(line, filter.show ?? 'ALL')
  );

export type ItemsEmptyState = 'noItems' | 'noMatches' | undefined;

/**
 * What the table says when it shows no rows: "No items yet" for a tender with
 * no lines, "No items match the filters." when the filters hide them all.
 */
export const emptyState = (
  lines: readonly TenderLine[],
  shown: readonly TenderLine[]
): ItemsEmptyState => {
  if (lines.length === 0) return 'noItems';
  if (shown.length === 0) return 'noMatches';
  return undefined;
};

// ── Row marks ───────────────────────────────────────────────────────────────

/** "No total units", on an incomplete line in Planning only. */
export const incompleteBadge = (
  line: TenderLine,
  status: TenderStatus
): string | undefined =>
  status === 'PLANNING' && line.isIncomplete
    ? t('tender.items.no-total-units')
    : undefined;

/** "Also on line 4" / "Also on lines 4, 9", naming the item's other lines. */
export const duplicateBadge = (line: TenderLine): string | undefined => {
  if (!line.isDuplicate || line.duplicateLineNumbers.length === 0)
    return undefined;
  const others = [...line.duplicateLineNumbers].sort((a, b) => a - b);
  return tPlural('tender.items.also-on-lines', others.length, {
    lines: others.join(', '),
  });
};

/**
 * The warning tint and leading bar go with the incomplete badge; a duplicate
 * has no tint, because it can be meant.
 */
export const rowWarning = (
  line: TenderLine,
  status: TenderStatus
): 'warning' | undefined =>
  incompleteBadge(line, status) ? 'warning' : undefined;

// ── Selection actions ───────────────────────────────────────────────────────

/**
 * The selected lines an action acts on: those the list shows, in line order.
 * A selected line the search or Show has hidden is left alone.
 */
export const actedOn = (
  selectedIds: readonly string[],
  shown: readonly TenderLine[]
): TenderLine[] => {
  const selected = new Set(selectedIds);
  return inLineOrder(shown.filter(line => selected.has(line.id)));
};

export type Direction = 'up' | 'down';

/**
 * The line number Move up or Move down sends the one acted-on line to, or
 * undefined when the button is disabled: not exactly one line, or the line is
 * already at the end it would move past.
 */
export const moveOneTarget = (
  acted: readonly TenderLine[],
  lineCount: number,
  direction: Direction
): number | undefined => {
  if (acted.length !== 1) return undefined;
  const target = acted[0].lineNumber + (direction === 'up' ? -1 : 1);
  return target >= 1 && target <= lineCount ? target : undefined;
};

/**
 * A move still saving: the lines it moves and the line number it sends the
 * first of them to.
 */
export type LineMove = { ids: readonly string[]; lineNumber: number };

/**
 * The lines as the user last moved them, for Move up and Move down shown at
 * once (#2926; core ui-surface S1 › saving): each move still saving, in the
 * order made, takes its lines out and puts them back at its line number, with
 * that number and the ones after it. The other lines keep the numbers the
 * server gave them until it answers, which may renumber them (they show as
 * waiting). With nothing moving, the lines are returned as they came.
 */
export const linesAsMoved = (
  lines: readonly TenderLine[],
  moves: readonly LineMove[]
): readonly TenderLine[] => {
  if (moves.length === 0) return lines;
  return moves.reduce<readonly TenderLine[]>((order, move) => {
    const ids = new Set(move.ids);
    const moving = order.filter(line => ids.has(line.id));
    if (moving.length === 0) return order;
    const rest = order.filter(line => !ids.has(line.id));
    const at = Math.min(Math.max(move.lineNumber - 1, 0), rest.length);
    return [
      ...rest.slice(0, at),
      ...moving.map((line, index) => ({
        ...line,
        lineNumber: move.lineNumber + index,
      })),
      ...rest.slice(at),
    ];
  }, inLineOrder(lines));
};

/**
 * Why Move up or Move down is disabled, or undefined while it can move the
 * line (or nothing is selected, when the bar isn't shown): several lines are
 * acted on; every selected line is hidden by the search or Show, so none is;
 * or the one line is already at the end it would move past.
 */
export const moveOneReason = (
  acted: readonly TenderLine[],
  selectedCount: number,
  lineCount: number,
  direction: Direction
): string | undefined => {
  if (acted.length > 1) return t('tender.items.move-one-several-selected');
  if (acted.length === 0)
    return selectedCount > 0
      ? tPlural('tender.items.move-selected-hidden', selectedCount)
      : undefined;
  if (moveOneTarget(acted, lineCount, direction) !== undefined)
    return undefined;
  return direction === 'up'
    ? t('tender.items.move-up-first-line')
    : t('tender.items.move-down-last-line');
};

/**
 * Why Move to line… is disabled, or undefined while it can move the lines (or
 * nothing is selected, when the bar isn't shown): every selected line is
 * hidden by the search or Show, so none is acted on; or the lines acted on are
 * every line of the tender, so the only line they fit at is the one they're
 * already on and the window could move nothing.
 */
export const moveToLineReason = (
  actedCount: number,
  selectedCount: number,
  lineCount: number
): string | undefined => {
  if (actedCount === 0)
    return selectedCount > 0
      ? tPlural('tender.items.move-selected-hidden', selectedCount)
      : undefined;
  return actedCount >= lineCount
    ? tPlural('tender.items.move-to-line-all-selected', actedCount)
    : undefined;
};

/**
 * Why Delete is disabled, or undefined while it can delete the lines (or
 * nothing is selected, when the bar isn't shown): every selected line is
 * hidden by the search or Show, so none is acted on.
 */
export const deleteLinesReason = (
  actedCount: number,
  selectedCount: number
): string | undefined =>
  actedCount === 0 && selectedCount > 0
    ? tPlural('tender.items.delete-selected-hidden', selectedCount)
    : undefined;

/** The highest line number `count` lines can go to: the rest must fit after. */
export const moveMax = (lineCount: number, count: number): number =>
  lineCount - count + 1;

/** The Move window starts on the first acted-on line's number. */
export const moveStart = (acted: readonly TenderLine[]): number | undefined =>
  acted[0]?.lineNumber;

/** A whole number from 1 to the highest; Move is disabled otherwise. */
export const moveToValid = (value: number | undefined, max: number): boolean =>
  value !== undefined && Number.isInteger(value) && value >= 1 && value <= max;

export const moveTitle = (count: number): string =>
  tPlural('tender.items.move-title', count);

export const moveHint = (max: number): string =>
  t('tender.items.to-line-hint', { max });

/** The `moveTenderLines` input: the lines in their order, and where to. */
export const moveInput = (
  tenderId: string,
  acted: readonly TenderLine[],
  lineNumber: number
): MoveTenderLinesVariables['input'] => ({
  tenderId,
  ids: inLineOrder(acted).map(line => line.id),
  lineNumber,
});

export type DropPosition = 'above' | 'below';

/**
 * Where dropping a dragged line above or below another puts it: the line
 * number to move it to, or undefined when the drop changes nothing.
 */
export const dropLineNumber = (
  dragged: TenderLine,
  target: TenderLine,
  position: DropPosition
): number | undefined => {
  if (dragged.id === target.id) return undefined;
  const number =
    dragged.lineNumber < target.lineNumber
      ? target.lineNumber - (position === 'above' ? 1 : 0)
      : target.lineNumber + (position === 'above' ? 0 : 1);
  return number === dragged.lineNumber ? undefined : number;
};

/**
 * Where a line dragged through the rows shown lands, from its index in their
 * new order: above the row it now comes before, or below the last. The line
 * number to move it to, or undefined when the drop changes nothing. In a
 * filtered list it lands beside the shown line it was dropped by, whatever is
 * hidden between them.
 */
export const dropIndexLineNumber = (
  shown: readonly TenderLine[],
  draggedId: string,
  index: number
): number | undefined => {
  const dragged = shown.find(line => line.id === draggedId);
  if (!dragged) return undefined;
  const others = shown.filter(line => line.id !== draggedId);
  const after = others[index];
  if (after) return dropLineNumber(dragged, after, 'above');
  const before = others[index - 1];
  if (before) return dropLineNumber(dragged, before, 'below');
  return undefined;
};

// ── Reading the list again ──────────────────────────────────────────────────

/**
 * How a move went, as a window's outcome, with a failed move saying whether
 * the lines were read again after it. The move may have landed with its
 * answer lost, so only a list read afterwards shows where the lines are.
 */
export type MoveOutcome =
  | Exclude<WindowOutcome<string>, { kind: 'failed' }>
  | { kind: 'failed'; reread: boolean };

/**
 * What a move made outside a window shows under the table: the server's
 * refusal, or that a failed move wasn't saved and the list was read again. A
 * failed move whose re-read failed too shows nothing here: the error modal has
 * reported it, and the lines shown are the ones last read.
 */
export const moveAlert = (outcome: MoveOutcome): string | undefined => {
  if (outcome.kind === 'refused') return outcome.refusal;
  if (outcome.kind === 'failed' && outcome.reread)
    return t('tender.items.move-failed');
  return undefined;
};

/**
 * The lines a read of the list publishes: the server's answer, or, when a
 * re-read fails, the lines already shown, so a lost connection doesn't empty
 * the table. A failed first read of a tender keeps nothing: the lines shown
 * then are another tender's.
 */
export const linesAfterRead = <T>(
  read: T | undefined,
  shown: T | undefined,
  refetching: boolean
): T | undefined => read ?? (refetching ? shown : undefined);

// ── Delete window ───────────────────────────────────────────────────────────

/**
 * What the Delete window asks: how many lines it deletes, as every other
 * screen's bulk delete asks, not each line by name.
 */
export const deleteMessage = (count: number): string =>
  tPlural('messages.confirm-delete-tender-lines', count);

export type DeleteOutcome = {
  id: string;
  response: { __typename: string; error?: { description: string } };
};

/**
 * What the server's per-line answers come to: how many lines went, and the
 * first refusal, shown once however many lines it refused.
 */
export const deleteOutcome = (
  outcomes: readonly DeleteOutcome[]
): LinesOutcome => {
  let applied = 0;
  let message: string | undefined;
  for (const outcome of outcomes) {
    if (outcome.response.__typename === 'DeleteResponse') applied += 1;
    else message ??= outcome.response.error?.description;
  }
  return { applied, message };
};

/**
 * Whether the delete was kept whole: what the tender header's save status
 * counts.
 */
export const deleteKept = (outcome: LinesOutcome): boolean =>
  outcome.applied > 0 && outcome.message === undefined;

// ── What holds up confirming (rules § finding gaps) ─────────────────────────

/** The Items tab's part of what holds up confirming. */
export type ItemsGap =
  { kind: 'noLines' } | { kind: 'incomplete'; count: number };

/**
 * Worked out from the lines: a tender with no lines, or with lines the server
 * marks incomplete, can't be confirmed.
 */
export const itemsGaps = (lines: readonly TenderLine[]): ItemsGap[] => {
  if (lines.length === 0) return [{ kind: 'noLines' }];
  const count = lines.filter(line => line.isIncomplete).length;
  return count > 0 ? [{ kind: 'incomplete', count }] : [];
};

/**
 * A gap's words in the "To confirm:" notice at the top of the tab: "no items
 * added", or "2 items are missing a total quantity".
 */
export const neededGapText = (gap: ItemsGap): string =>
  gap.kind === 'noLines'
    ? t('tender.items.no-items-added')
    : tPlural('tender.items.gap-missing-quantity', gap.count);

/**
 * The Items tab's "To confirm" notice (items ui-surface › moving on): "To
 * confirm: 1 item is missing a total quantity.", as Plan's reads. Each gap is
 * a link where there is something to go to: the incomplete lines (shown on
 * their own, the line opened when there is one, as the Review and confirm
 * window's Items link does), or a new line when there are none and the user
 * can add one.
 */
export const itemsToConfirm = (
  gaps: readonly ItemsGap[],
  actions: {
    canAdd: boolean;
    onShowIncomplete: () => void;
    onAddItem: () => void;
  }
): ToConfirmContent => ({
  sentence: 'tender.items.to-confirm',
  gaps: gaps.map(gap =>
    gap.kind === 'incomplete'
      ? {
          text: neededGapText(gap),
          testId: 'tender-items-gap-link-incomplete',
          onFix: actions.onShowIncomplete,
        }
      : actions.canAdd
        ? {
            text: neededGapText(gap),
            testId: 'tender-items-gap-link-no-items',
            onFix: actions.onAddItem,
          }
        : { text: neededGapText(gap) }
  ),
});

/** How many things to fix: the lines missing a total, or 1 for no lines. */
const gapCount = (gaps: readonly ItemsGap[]): number =>
  gaps.reduce(
    (sum, gap) => sum + (gap.kind === 'incomplete' ? gap.count : 1),
    0
  );

/**
 * The Items step's flag: once the gaps have been listed, how many are left.
 * None before, and none once nothing is left.
 */
export const itemsStepFlag = (
  listed: boolean,
  gaps: readonly ItemsGap[]
): StepFlag | undefined => {
  const count = gapCount(gaps);
  return listed && count > 0 ? { count, note: itemsStepNote(gaps) } : undefined;
};

/** The Items step's note: no items, or how many are missing a quantity. */
export const itemsStepNote = (gaps: readonly ItemsGap[]): string =>
  gaps
    .map(gap =>
      gap.kind === 'noLines'
        ? t('tender.steps.no-items')
        : tPlural('tender.items.gap-missing-quantity', gap.count)
    )
    .join('; ');

/**
 * The Items step's work is done: at least one item, and no line missing
 * anything.
 */
export const itemsDone = (gaps: readonly ItemsGap[]): boolean =>
  gaps.length === 0;

/** The gaps stay listed until they have all been fixed. */
export const gapsStillListed = (
  listed: boolean,
  gaps: readonly ItemsGap[]
): boolean => listed && gaps.length > 0;

/** The gaps notice shows once listed, while the tender is planned. */
export const showsGapsNotice = (
  listed: boolean,
  status: TenderStatus,
  gaps: readonly ItemsGap[]
): boolean => listed && status === 'PLANNING' && gaps.length > 0;

export type NextSourcePress = { open: boolean; listed: boolean };

/**
 * The first press of Next: Source on a tab with gaps lists them and stays; the
 * next press, or a press with nothing to fix, opens the Source tab.
 */
export const pressNextSource = (
  listed: boolean,
  gaps: readonly ItemsGap[]
): NextSourcePress =>
  gaps.length > 0 && !listed
    ? { open: false, listed: true }
    : { open: true, listed: gapsStillListed(listed, gaps) };

/** Next: Source ends the tab while the tender is planned. */
export const showsNextSource = (status: TenderStatus): boolean =>
  status === 'PLANNING';

/**
 * The Items tab's Next action for the page footer: Next: Source while the
 * tender is planned, except while lines are selected, when the bulk-action
 * bar takes the footer's place.
 */
export const nextSourceAction = (
  status: TenderStatus,
  selecting: boolean,
  onPress: () => void
): NextAction | undefined =>
  showsNextSource(status) && !selecting
    ? {
        label: t('tender.items.next-source'),
        testId: 'tender-items-next-source',
        onPress,
      }
    : undefined;

/**
 * Arriving from the Confirm window's Items link: the list shows Incomplete
 * items, and opens the line when there is only one.
 */
export const arrivalFromConfirm = (
  lines: readonly TenderLine[]
): { filter: ItemsFilter; openLineId?: string } => {
  const incomplete = inLineOrder(lines).filter(line => line.isIncomplete);
  return {
    filter: { ...DEFAULT_FILTER, show: 'INCOMPLETE' },
    openLineId: incomplete.length === 1 ? incomplete[0].id : undefined,
  };
};
