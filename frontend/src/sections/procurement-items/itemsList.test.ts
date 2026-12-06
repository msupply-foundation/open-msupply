import { describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import { setDictionaries, setLocale, tAround } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { parseCsv } from '@/domain/reportFiles/csv';
import type { TenderStatus } from '../procurement/frame/tenderSteps';
import {
  confirmGapLines,
  gapText,
} from '../procurement-sourcing/confirmWindow';
import {
  actedOn,
  addItemsReason,
  arrivalFromConfirm,
  canChangeLines,
  deleteListing,
  deleteRefusals,
  deleteTitle,
  dropIndexLineNumber,
  dropLineNumber,
  duplicateBadge,
  carriesFiles,
  emptyState,
  itemsDownload,
  itemsDownloadDisabled,
  incompleteBadge,
  inLineOrder,
  itemsGaps,
  itemsDone,
  itemsStepFlag,
  lineColumnValue,
  linesAfterRead,
  moveAlert,
  moveHint,
  moveInput,
  moveMax,
  linesAsMoved,
  moveOneReason,
  moveOneTarget,
  moveToLineReason,
  deleteLinesReason,
  moveStart,
  moveTitle,
  neededGapText,
  moveToValid,
  pressNextSource,
  rowWarning,
  selectionEnabled,
  showsAddChoices,
  showsAddItems,
  showsGapsNotice,
  showsGrip,
  showsNextSource,
  shownItemDetails,
  visibleLines,
  DEFAULT_FILTER,
  LINE_COLUMNS,
  type TenderLine,
} from './itemsList';
import {
  itemsExportHeaders,
  itemsExportRows,
  itemsToCsv,
  LINE_NUMBER_HEADING,
  TEMPLATE_HEADINGS,
} from './itemsToCsv';
import { showsLineLockedNotice } from './lineWindow';
import { createDeleteWindow, createMoveWindow, isDone } from './lineWindows';
import { TenderLines } from './tenderItems.generated';

const DONE = { kind: 'done' } as const;
const FAILED = { kind: 'failed' } as const;

/**
 * The order a move gives, as the server applies it (rules § line numbers):
 * the moved lines, in their order, from `lineNumber` on, and every line
 * renumbered from 1. The ids in their new order. A model of the server's
 * renumbering, checked against the screen's move and drop targets; the screen
 * itself shows the order the server returns.
 */
const orderAfterMove = (
  lines: readonly TenderLine[],
  ids: readonly string[],
  lineNumber: number
): string[] => {
  const moving = new Set(ids);
  const ordered = inLineOrder(lines);
  const moved = ordered.filter(line => moving.has(line.id));
  const rest = ordered.filter(line => !moving.has(line.id));
  return [
    ...rest.slice(0, lineNumber - 1),
    ...moved,
    ...rest.slice(lineNumber - 1),
  ].map(line => line.id);
};

// The English catalogue, so a string reads as the user sees it.
setDictionaries({ en: commonEn });
setLocale('en');

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];
const AFTER_PLANNING = STATUSES.filter(status => status !== 'PLANNING');

let nextId = 0;
const line = (overrides: Partial<TenderLine> = {}): TenderLine => {
  nextId += 1;
  return {
    id: `line-${nextId}`,
    tenderId: 'tender-1',
    lineNumber: nextId,
    itemId: `item-${nextId}`,
    itemCode: `C${nextId}`,
    itemName: `Item ${nextId}`,
    unitName: 'tablet',
    productSpecifications: null,
    packSize: 10,
    numberOfPacks: 5,
    totalQuantity: 50,
    supplyConditions: null,
    internalComment: null,
    estimatedPricePerUnit: null,
    isIncomplete: false,
    isDuplicate: false,
    duplicateLineNumbers: [],
    ...overrides,
  };
};

/** Lines numbered 1 to n, in order. */
const linesOf = (count: number): TenderLine[] =>
  Array.from({ length: count }, (_, index) =>
    line({ lineNumber: index + 1, id: `l${index + 1}` })
  );

const ids = (lines: readonly TenderLine[]) => lines.map(l => l.id);

const amoxicillin = line({
  itemCode: 'AMX250',
  itemName: 'Amoxicillin 250mg',
  lineNumber: 1,
});
const paracetamol = line({
  itemCode: 'PCM500',
  itemName: 'Paracetamol 500mg',
  lineNumber: 2,
});
const zinc = line({
  itemCode: 'ZN20',
  itemName: 'Zinc sulphate',
  lineNumber: 3,
});

describe('OMS-REG-PRCM-ITM-01.1 the list shows every line of the tender', () => {
  it('shows every line it is given, and reads the lines of one tender', () => {
    const lines = [zinc, amoxicillin, paracetamol];
    expect(ids(visibleLines(lines, DEFAULT_FILTER)).sort()).toEqual(
      ids(lines).sort()
    );
    // The read asks for one tender's lines by its id.
    expect(TenderLines.query).toContain(
      'tenderLines(storeId: $storeId, tenderId: $tenderId)'
    );
  });
});

describe('OMS-REG-PRCM-ITM-01.2 each row shows the line details', () => {
  it('has the line, code, name, packs, pack size, total, unit, specifications, conditions and comment', () => {
    expect(LINE_COLUMNS).toEqual([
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
    ]);
    const row = line({
      lineNumber: 4,
      itemCode: 'AMX250',
      itemName: 'Amoxicillin 250mg',
      numberOfPacks: 380,
      packSize: 100,
      totalQuantity: 38000,
      unitName: 'tube',
      productSpecifications: 'WHO PQ',
      supplyConditions: '24 months shelf life',
      internalComment: 'Check stock first',
    });
    expect(LINE_COLUMNS.map(column => lineColumnValue(row, column))).toEqual([
      4,
      'AMX250',
      'Amoxicillin 250mg',
      380,
      100,
      38000,
      'tube',
      'WHO PQ',
      '24 months shelf life',
      'Check stock first',
    ]);
  });

  it('leaves packs and pack size blank on a total-quantity-only line', () => {
    const totalOnly = line({
      packSize: null,
      numberOfPacks: null,
      totalQuantity: 500,
    });
    expect(lineColumnValue(totalOnly, 'packSize')).toBeNull();
    expect(lineColumnValue(totalOnly, 'numberOfPacks')).toBeNull();
    expect(lineColumnValue(totalOnly, 'totalQuantity')).toBe(500);
  });
});

describe('OMS-REG-PRCM-ITM-01.16 the rows are in line-number order', () => {
  it('orders the rows by line number whatever order they arrive in', () => {
    expect(
      ids(visibleLines([zinc, amoxicillin, paracetamol], DEFAULT_FILTER))
    ).toEqual(ids([amoxicillin, paracetamol, zinc]));
  });
});

describe('OMS-REG-PRCM-ITM-01.3 searching by part of an item code', () => {
  it('shows only the lines whose code contains the text, in any case', () => {
    const lines = [amoxicillin, paracetamol, zinc];
    expect(ids(visibleLines(lines, { codeOrName: 'mx2' }))).toEqual([
      amoxicillin.id,
    ]);
    expect(ids(visibleLines(lines, { codeOrName: 'PCM' }))).toEqual([
      paracetamol.id,
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-01.4 searching by part of an item name', () => {
  it('shows only the lines whose name contains the text, in any case', () => {
    const lines = [amoxicillin, paracetamol, zinc];
    expect(ids(visibleLines(lines, { codeOrName: 'SULPH' }))).toEqual([
      zinc.id,
    ]);
    expect(ids(visibleLines(lines, { codeOrName: '500mg' }))).toEqual([
      paracetamol.id,
    ]);
    expect(visibleLines(lines, { codeOrName: 'ibuprofen' })).toEqual([]);
  });
});

describe('OMS-REG-PRCM-ITM-01.5 Incomplete items shows the lines with no total', () => {
  it('shows only the lines the server marks incomplete', () => {
    const noTotal = line({
      totalQuantity: null,
      numberOfPacks: null,
      isIncomplete: true,
    });
    const packSizeOnly = line({
      packSize: 10,
      numberOfPacks: null,
      totalQuantity: null,
      isIncomplete: true,
    });
    const lines = [amoxicillin, noTotal, packSizeOnly];
    expect(ids(visibleLines(lines, { show: 'INCOMPLETE' }))).toEqual(
      ids([noTotal, packSizeOnly])
    );
  });
});

describe('OMS-REG-PRCM-ITM-01.6 Duplicate item codes shows every duplicate line', () => {
  it('shows each line whose item is on another line, and no other', () => {
    const first = line({
      itemId: 'amx',
      lineNumber: 1,
      isDuplicate: true,
      duplicateLineNumbers: [3],
    });
    const other = line({ itemId: 'pcm', lineNumber: 2 });
    const again = line({
      itemId: 'amx',
      lineNumber: 3,
      isDuplicate: true,
      duplicateLineNumbers: [1],
    });
    expect(
      ids(visibleLines([first, other, again], { show: 'DUPLICATE' }))
    ).toEqual(ids([first, again]));
  });

  it('combines with the search', () => {
    const first = line({
      itemCode: 'AMX',
      isDuplicate: true,
      duplicateLineNumbers: [9],
    });
    const second = line({
      itemCode: 'PCM',
      isDuplicate: true,
      duplicateLineNumbers: [8],
    });
    expect(
      ids(
        visibleLines([first, second], { show: 'DUPLICATE', codeOrName: 'pcm' })
      )
    ).toEqual([second.id]);
  });
});

describe('OMS-REG-PRCM-ITM-01.7 a total with no pack size is not incomplete', () => {
  it('carries no mark and stays out of Incomplete items', () => {
    // As the server answers a total-quantity-only line.
    const totalOnly = line({
      packSize: null,
      numberOfPacks: null,
      totalQuantity: 500,
      isIncomplete: false,
    });
    expect(incompleteBadge(totalOnly, 'PLANNING')).toBeUndefined();
    expect(visibleLines([totalOnly], { show: 'INCOMPLETE' })).toEqual([]);
    expect(itemsGaps([totalOnly])).toEqual([]);
  });
});

describe('OMS-REG-PRCM-ITM-01.8 an incomplete line carries "No total units" in Planning', () => {
  it('badges the row and tints it as a warning', () => {
    const noTotal = line({ totalQuantity: null, isIncomplete: true });
    expect(incompleteBadge(noTotal, 'PLANNING')).toBe('No total units');
    expect(rowWarning(noTotal, 'PLANNING')).toBe('warning');
    expect(incompleteBadge(amoxicillin, 'PLANNING')).toBeUndefined();
    expect(rowWarning(amoxicillin, 'PLANNING')).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-01.9 a duplicate line names the other lines', () => {
  it('says "Also on line 4" for one other line', () => {
    const dup = line({ isDuplicate: true, duplicateLineNumbers: [4] });
    expect(duplicateBadge(dup)).toBe('Also on line 4');
  });

  it('says "Also on lines 4, 9" for several, in line order', () => {
    const dup = line({ isDuplicate: true, duplicateLineNumbers: [9, 4] });
    expect(duplicateBadge(dup)).toBe('Also on lines 4, 9');
  });

  it('has no tint, and no badge on a line that is not a duplicate', () => {
    const dup = line({ isDuplicate: true, duplicateLineNumbers: [4] });
    expect(rowWarning(dup, 'PLANNING')).toBeUndefined();
    expect(duplicateBadge(amoxicillin)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-01.10 a tender with no lines shows "No items yet" after Planning, or to a user who can\'t add items', () => {
  it('is the empty state after Planning and without the ability, the ways to add items in Planning', () => {
    expect(emptyState([], [])).toBe('noItems');
    expect(commonEn['tender.items.empty']).toBe('No items yet');
    expect(showsAddChoices([], 'PLANNING', true)).toBe(true);
    expect(showsAddChoices([], 'PLANNING', false)).toBe(false);
    for (const status of AFTER_PLANNING)
      expect(showsAddChoices([], status, true)).toBe(false);
  });

  it('says no items match when the filters hide every line', () => {
    expect(emptyState([amoxicillin], [])).toBe('noMatches');
    expect(emptyState([amoxicillin], [amoxicillin])).toBeUndefined();
    expect(commonEn['tender.items.no-matches']).toBe(
      'No items match the filters.'
    );
  });
});

describe('OMS-REG-PRCM-ITM-01.17 from Confirmed on, rows carry no incomplete mark', () => {
  it('drops the badge and the tint after Planning', () => {
    const noTotal = line({ totalQuantity: null, isIncomplete: true });
    for (const status of AFTER_PLANNING) {
      expect(incompleteBadge(noTotal, status)).toBeUndefined();
      expect(rowWarning(noTotal, status)).toBeUndefined();
    }
  });
});

describe('OMS-REG-PRCM-ITM-01.11 a tender with no lines can not be confirmed', () => {
  it('counts no lines as a gap', () => {
    expect(itemsGaps([])).toEqual([{ kind: 'noLines' }]);
    // As the Review and confirm window lists it.
    expect(confirmGapLines(['NO_LINES'], []).map(gapText)).toEqual([
      'Items: No items added',
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-01.12 a tender with an incomplete line can not be confirmed', () => {
  it('counts each line the server marks incomplete', () => {
    const lines = [
      amoxicillin,
      line({ totalQuantity: null, isIncomplete: true }),
      line({ totalQuantity: null, isIncomplete: true }),
    ];
    expect(itemsGaps(lines)).toEqual([{ kind: 'incomplete', count: 2 }]);
    // As the Review and confirm window lists them.
    expect(confirmGapLines(['INCOMPLETE_LINES'], lines).map(gapText)).toEqual([
      'Items: 2 items are missing a total quantity',
    ]);
    expect(
      confirmGapLines(['INCOMPLETE_LINES'], lines.slice(0, 2)).map(gapText)
    ).toEqual(['Items: 1 item is missing a total quantity']);
  });
});

describe('OMS-REG-PRCM-ITM-01.13 a tender whose lines all have a total can be confirmed', () => {
  it('has no gaps on the Items tab', () => {
    const totalOnly = line({
      packSize: null,
      numberOfPacks: null,
      totalQuantity: 5,
    });
    expect(itemsGaps([amoxicillin, totalOnly])).toEqual([]);
    expect(itemsStepFlag(true, [])).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-01.14 the first Next: Source with gaps stays and lists them', () => {
  it('lists the gaps and stays on the tab', () => {
    const gaps = itemsGaps([line({ isIncomplete: true })]);
    expect(pressNextSource(false, gaps)).toEqual({ open: false, listed: true });
    expect(showsGapsNotice(true, 'PLANNING', gaps)).toBe(true);
    expect(showsGapsNotice(false, 'PLANNING', gaps)).toBe(false);
    expect(gaps.map(neededGapText)).toEqual([
      '1 item is missing a total quantity',
    ]);
    expect(itemsGaps([]).map(neededGapText)).toEqual(['no items added']);
  });

  it('flags the Items step once listed, with how many are left and what they are', () => {
    const gaps = itemsGaps([
      line({ isIncomplete: true }),
      line({ isIncomplete: true }),
    ]);
    expect(itemsStepFlag(false, gaps)).toBeUndefined();
    expect(itemsStepFlag(true, gaps)).toEqual({
      count: 2,
      note: '2 items are missing a total quantity',
    });
    expect(itemsStepFlag(true, itemsGaps([]))).toEqual({
      count: 1,
      note: 'No items added',
    });
  });

  it('is done with at least one item and none missing anything', () => {
    expect(itemsDone(itemsGaps([line()]))).toBe(true);
    expect(itemsDone(itemsGaps([]))).toBe(false);
    expect(itemsDone(itemsGaps([line(), line({ isIncomplete: true })]))).toBe(
      false
    );
  });

  it('shows Next: Source only while planning', () => {
    expect(showsNextSource('PLANNING')).toBe(true);
    for (const status of AFTER_PLANNING)
      expect(showsNextSource(status)).toBe(false);
  });
});

describe('OMS-REG-PRCM-ITM-01.15 a second Next: Source opens the Source tab', () => {
  it('opens Source once the gaps are listed, or straight away with none', () => {
    const gaps = itemsGaps([]);
    expect(pressNextSource(true, gaps)).toEqual({ open: true, listed: true });
    expect(pressNextSource(false, [])).toEqual({ open: true, listed: false });
  });
});

describe('OMS-REG-PRCM-ITM-01.18 the Confirm window opens the tab on Incomplete items', () => {
  it('shows Incomplete items, and opens the line when it is the only one', () => {
    const missing = line({ isIncomplete: true });
    expect(arrivalFromConfirm([amoxicillin, missing])).toEqual({
      filter: { codeOrName: null, show: 'INCOMPLETE' },
      openLineId: missing.id,
    });
    const another = line({ isIncomplete: true });
    expect(arrivalFromConfirm([missing, another]).openLineId).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-05.1 deleting a line removes it', () => {
  it('deletes the acted-on line and reports no refusal when the server deletes it', () => {
    const lines = linesOf(4);
    const acted = actedOn(['l2'], lines);
    expect(ids(acted)).toEqual(['l2']);
    expect(
      deleteRefusals([{ id: 'l2', response: { __typename: 'DeleteResponse' } }])
    ).toEqual([]);
  });
});

describe('OMS-REG-PRCM-ITM-05.2 deleting renumbers the lines after it', () => {
  it('shows the numbers the server gives, never a row position', () => {
    // Line 2 of 4 deleted: the server renumbers 3 and 4 to 2 and 3.
    const after = [
      line({ id: 'l1', lineNumber: 1 }),
      line({ id: 'l3', lineNumber: 2 }),
      line({ id: 'l4', lineNumber: 3 }),
    ];
    const shown = visibleLines(after, DEFAULT_FILTER);
    expect(shown.map(l => lineColumnValue(l, 'lineNumber'))).toEqual([1, 2, 3]);
    expect(ids(shown)).toEqual(['l1', 'l3', 'l4']);
  });
});

describe('OMS-REG-PRCM-ITM-05.3 the Delete window lists each line by number and name', () => {
  it('reads "Line n: name" for each, in line order', () => {
    expect(deleteListing([paracetamol, amoxicillin])).toEqual([
      'Line 1: Amoxicillin 250mg',
      'Line 2: Paracetamol 500mg',
    ]);
    expect(deleteTitle(1)).toBe('Delete 1 item?');
    expect(deleteTitle(3)).toBe('Delete 3 items?');
  });
});

describe('OMS-REG-PRCM-ITM-05.4 deleting several selected lines removes them all', () => {
  it('acts on every selected line shown', () => {
    const lines = linesOf(5);
    expect(ids(actedOn(['l4', 'l2'], lines))).toEqual(['l2', 'l4']);
    expect(
      deleteRefusals([
        { id: 'l2', response: { __typename: 'DeleteResponse' } },
        { id: 'l4', response: { __typename: 'DeleteResponse' } },
      ])
    ).toEqual([]);
  });
});

describe('OMS-REG-PRCM-ITM-05.5 Delete acts only on the selected lines the list shows', () => {
  it('leaves a selected line the search has hidden', () => {
    const lines = [amoxicillin, paracetamol, zinc];
    const shown = visibleLines(lines, { codeOrName: 'amox' });
    const acted = actedOn([amoxicillin.id, zinc.id], shown);
    expect(ids(acted)).toEqual([amoxicillin.id]);
    expect(deleteListing(acted)).toEqual(['Line 1: Amoxicillin 250mg']);
  });

  it('leaves a selected line Show has hidden', () => {
    const missing = line({ isIncomplete: true });
    const shown = visibleLines([amoxicillin, missing], { show: 'INCOMPLETE' });
    expect(ids(actedOn([amoxicillin.id, missing.id], shown))).toEqual([
      missing.id,
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-05.6 deleting once the tender is confirmed is rejected', () => {
  it('offers no delete after Planning, and shows the server refusal', () => {
    for (const status of AFTER_PLANNING)
      expect(canChangeLines(status, true)).toBe(false);
    expect(
      deleteRefusals([
        {
          id: 'l1',
          response: {
            __typename: 'DeleteTenderLineError',
            error: {
              description:
                'Lines can be changed only while the tender is in Planning',
            },
          },
        },
      ])
    ).toEqual(['Lines can be changed only while the tender is in Planning']);
  });
});

describe('OMS-REG-PRCM-ITM-05.7 rows can not be selected once confirmed', () => {
  it('offers selection in Planning only, to a user who can edit', () => {
    expect(selectionEnabled('PLANNING', true)).toBe(true);
    expect(selectionEnabled('PLANNING', false)).toBe(false);
    for (const status of AFTER_PLANNING)
      expect(selectionEnabled(status, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-ITM-05.8 cancelling the Delete window deletes nothing', () => {
  it('closes without deleting', () => {
    createRoot(dispose => {
      const onDelete = vi.fn(() => Promise.resolve(DONE));
      const onClose = vi.fn();
      const windowState = createDeleteWindow({ onDelete, onClose });
      windowState.cancel();
      expect(onDelete).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledOnce();
      dispose();
    });
  });

  it('deletes on Delete and closes, or stays open with a refusal', async () => {
    const onClose = vi.fn();
    const done = createRoot(() =>
      createDeleteWindow({ onDelete: () => Promise.resolve(DONE), onClose })
    );
    await done.remove();
    expect(onClose).toHaveBeenCalledOnce();

    const refusedClose = vi.fn();
    const refused = createRoot(() =>
      createDeleteWindow({
        onDelete: () =>
          Promise.resolve({
            kind: 'refused' as const,
            refusal: ['Not in Planning'],
          }),
        onClose: refusedClose,
      })
    );
    await refused.remove();
    expect(refusedClose).not.toHaveBeenCalled();
    expect(refused.refusals()).toEqual(['Not in Planning']);
  });

  it('stays open, not busy, when the request fails', async () => {
    const onClose = vi.fn();
    const failed = createRoot(() =>
      createDeleteWindow({ onDelete: () => Promise.resolve(FAILED), onClose })
    );
    await failed.remove();
    expect(onClose).not.toHaveBeenCalled();
    expect(failed.busy()).toBe(false);
    expect(failed.refusals()).toEqual([]);
  });
});

describe('OMS-REG-PRCM-ITM-06.1 moving a line renumbers every line', () => {
  it('sends the line and its new number, and the lines renumber from 1', () => {
    const lines = linesOf(5);
    expect(moveInput('tender-1', [lines[3]], 2)).toEqual({
      tenderId: 'tender-1',
      ids: ['l4'],
      lineNumber: 2,
    });
    expect(orderAfterMove(lines, ['l4'], 2)).toEqual([
      'l1',
      'l4',
      'l2',
      'l3',
      'l5',
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-06.2 Move up and Move down move the one selected line by one place', () => {
  it('moves line 3 up to 2 and down to 4', () => {
    const lines = linesOf(5);
    const acted = actedOn(['l3'], lines);
    expect(moveOneTarget(acted, 5, 'up')).toBe(2);
    expect(moveOneTarget(acted, 5, 'down')).toBe(4);
    expect(orderAfterMove(lines, ['l3'], 2)).toEqual([
      'l1',
      'l3',
      'l2',
      'l4',
      'l5',
    ]);
  });

  it('is disabled unless exactly one line is selected', () => {
    const lines = linesOf(5);
    expect(
      moveOneTarget(actedOn(['l2', 'l3'], lines), 5, 'up')
    ).toBeUndefined();
    expect(moveOneTarget([], 5, 'down')).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-06.3 moving several lines keeps their order', () => {
  it('puts lines 5 and 7 at 1 and 2, in that order', () => {
    const lines = linesOf(7);
    const acted = actedOn(['l7', 'l5'], lines);
    expect(moveInput('tender-1', acted, 1).ids).toEqual(['l5', 'l7']);
    expect(orderAfterMove(lines, ['l5', 'l7'], 1)).toEqual([
      'l5',
      'l7',
      'l1',
      'l2',
      'l3',
      'l4',
      'l6',
    ]);
  });

  it('offers 1 to the lines less the number moved, plus 1, from the first line', () => {
    const lines = linesOf(7);
    const acted = actedOn(['l5', 'l7'], lines);
    expect(moveMax(7, 2)).toBe(6);
    expect(moveStart(acted)).toBe(5);
    expect(moveToValid(6, 6)).toBe(true);
    expect(moveToValid(7, 6)).toBe(false);
    expect(moveToValid(0, 6)).toBe(false);
    expect(moveToValid(2.5, 6)).toBe(false);
    expect(moveToValid(undefined, 6)).toBe(false);
    expect(moveTitle(1)).toBe('Move item');
    expect(moveTitle(2)).toBe('Move 2 items');
    expect(moveHint(6)).toBe('1 to 6. Several items keep their order.');
  });

  it('counts only a move or delete that was done as kept, for the header (#2444)', () => {
    expect(isDone({ kind: 'done' })).toBe(true);
    expect(isDone({ kind: 'refused', refusal: 'Locked' })).toBe(false);
    expect(isDone({ kind: 'failed' })).toBe(false);
  });

  it('moves at once from the window, and Cancel moves nothing', async () => {
    const lines = linesOf(7);
    const onMove = vi.fn(() => Promise.resolve(DONE));
    const onClose = vi.fn();
    const windowState = createRoot(() =>
      createMoveWindow({
        lines: actedOn(['l5', 'l7'], lines),
        lineCount: 7,
        onMove,
        onClose,
      })
    );
    expect(windowState.to()).toBe(5);
    windowState.setTo(undefined);
    expect(windowState.canMove()).toBe(false);
    windowState.setTo(1);
    await windowState.move();
    expect(onMove).toHaveBeenCalledWith(1);
    expect(onClose).toHaveBeenCalledOnce();

    const cancelMove = vi.fn(() => Promise.resolve(DONE));
    const cancelled = createRoot(() =>
      createMoveWindow({
        lines: [lines[0]],
        lineCount: 7,
        onMove: cancelMove,
        onClose: () => {},
      })
    );
    cancelled.cancel();
    expect(cancelMove).not.toHaveBeenCalled();
  });

  it('stays open with the server refusal', async () => {
    const onClose = vi.fn();
    const windowState = createRoot(() =>
      createMoveWindow({
        lines: linesOf(2),
        lineCount: 2,
        onMove: () =>
          Promise.resolve({
            kind: 'refused' as const,
            refusal: 'Not in Planning',
          }),
        onClose,
      })
    );
    await windowState.move();
    expect(onClose).not.toHaveBeenCalled();
    expect(windowState.refusal()).toBe('Not in Planning');
  });

  it('stays open, not busy, with To line kept when the request fails', async () => {
    const onClose = vi.fn();
    const windowState = createRoot(() =>
      createMoveWindow({
        lines: linesOf(7).slice(0, 1),
        lineCount: 7,
        onMove: () => Promise.resolve(FAILED),
        onClose,
      })
    );
    windowState.setTo(3);
    await windowState.move();
    expect(onClose).not.toHaveBeenCalled();
    expect(windowState.busy()).toBe(false);
    expect(windowState.to()).toBe(3);
    expect(windowState.refusal()).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-06.4 dropping a dragged row above or below another moves it there', () => {
  it('drags the last line above line 1 to make it line 1', () => {
    const lines = linesOf(7);
    const target = dropLineNumber(lines[6], lines[0], 'above');
    expect(target).toBe(1);
    expect(orderAfterMove(lines, ['l7'], target!)[0]).toBe('l7');
  });

  it('drops below a later row or above an earlier one', () => {
    const lines = linesOf(5);
    // Line 2 dropped below line 4 becomes line 4.
    expect(dropLineNumber(lines[1], lines[3], 'below')).toBe(4);
    expect(orderAfterMove(lines, ['l2'], 4)).toEqual([
      'l1',
      'l3',
      'l4',
      'l2',
      'l5',
    ]);
    // Line 2 dropped above line 4 becomes line 3.
    expect(dropLineNumber(lines[1], lines[3], 'above')).toBe(3);
    // Line 4 dropped below line 1 becomes line 2.
    expect(dropLineNumber(lines[3], lines[0], 'below')).toBe(2);
  });

  it('changes nothing for a drop on itself or next to where it is', () => {
    const lines = linesOf(5);
    expect(dropLineNumber(lines[2], lines[2], 'above')).toBeUndefined();
    expect(dropLineNumber(lines[2], lines[3], 'above')).toBeUndefined();
    expect(dropLineNumber(lines[2], lines[1], 'below')).toBeUndefined();
  });

  it('moves a line dragged to the top of the rows to line 1, and to the end to the last line', () => {
    const lines = linesOf(5);
    expect(dropIndexLineNumber(lines, 'l5', 0)).toBe(1);
    expect(dropIndexLineNumber(lines, 'l1', 4)).toBe(5);
    // Line 2 dragged to the fourth place becomes line 4.
    expect(dropIndexLineNumber(lines, 'l2', 3)).toBe(4);
  });

  it('changes nothing for a line dropped back in its own place', () => {
    const lines = linesOf(5);
    expect(dropIndexLineNumber(lines, 'l3', 2)).toBeUndefined();
    expect(dropIndexLineNumber(linesOf(1), 'l1', 0)).toBeUndefined();
  });

  it('in a filtered list, lands the line beside the shown line it was dropped by', () => {
    const lines = linesOf(7);
    // Lines 2, 4 and 6 shown: line 6 dragged to the top lands above line 2.
    const shown = [lines[1]!, lines[3]!, lines[5]!];
    expect(dropIndexLineNumber(shown, 'l6', 0)).toBe(2);
    // Line 2 dragged to the end lands below line 6.
    expect(dropIndexLineNumber(shown, 'l2', 2)).toBe(6);
  });
});

describe('OMS-REG-PRCM-ITM-06.14 Move up and Move down show at once, moving on from where the line shows', () => {
  it('returns the lines as they came while nothing is moving', () => {
    const lines = linesOf(4);
    expect(linesAsMoved(lines, [])).toBe(lines);
  });

  it('puts the moved line at its number, the others in their order around it', () => {
    const lines = linesOf(4);
    const moved = linesAsMoved(lines, [{ ids: ['l4'], lineNumber: 3 }]);
    expect(ids(moved)).toEqual(['l1', 'l2', 'l4', 'l3']);
    expect(moved.find(l => l.id === 'l4')?.lineNumber).toBe(3);
    // The others keep the server's numbers (and their rows) until it answers.
    expect(moved.find(l => l.id === 'l3')).toBe(lines[2]);
  });

  it('works each press out from where the line shows, so three presses of Move up move it three places', () => {
    const lines = linesOf(4);
    let pending: { ids: string[]; lineNumber: number }[] = [];
    for (let press = 0; press < 3; press++) {
      const shown = linesAsMoved(lines, pending);
      const acted = shown.filter(l => l.id === 'l4');
      const target = moveOneTarget(acted, shown.length, 'up');
      // A newer press for the line replaces the one still waiting.
      pending = [{ ids: ['l4'], lineNumber: target! }];
    }
    expect(pending).toEqual([{ ids: ['l4'], lineNumber: 1 }]);
    expect(ids(linesAsMoved(lines, pending))).toEqual(['l4', 'l1', 'l2', 'l3']);
  });

  it('applies the moves in the order made', () => {
    const moved = linesAsMoved(linesOf(4), [
      { ids: ['l1'], lineNumber: 2 },
      { ids: ['l4'], lineNumber: 1 },
    ]);
    expect(ids(moved)).toEqual(['l4', 'l2', 'l1', 'l3']);
  });
});

describe('OMS-REG-PRCM-ITM-06.11 a move that failed reads the lines again', () => {
  it('says the move was not saved once the list has been read again', () => {
    expect(moveAlert({ kind: 'failed', reread: true })).toBe(
      "The move couldn't be saved. The list shows the lines as they are now."
    );
  });

  it('says nothing under the table when the list could not be read again either', () => {
    expect(moveAlert({ kind: 'failed', reread: false })).toBeUndefined();
  });

  it("shows the server's refusal, and nothing for a move that was saved", () => {
    expect(moveAlert({ kind: 'refused', refusal: 'Not in Planning' })).toBe(
      'Not in Planning'
    );
    expect(moveAlert({ kind: 'done' })).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-06.11 a failed re-read keeps the lines shown', () => {
  const shown = { totalCount: 2, nodes: linesOf(2) };
  const read = { totalCount: 1, nodes: linesOf(1) };

  it("shows the server's answer when the read works", () => {
    expect(linesAfterRead(read, shown, true)).toBe(read);
    expect(linesAfterRead(read, undefined, false)).toBe(read);
  });

  it('keeps the lines shown when a re-read fails, rather than emptying the table', () => {
    expect(linesAfterRead(undefined, shown, true)).toBe(shown);
  });

  it("keeps nothing when a tender's first read fails: the lines shown are another tender's", () => {
    expect(linesAfterRead(undefined, shown, false)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-06.6 moving lines once the tender is confirmed is rejected', () => {
  it('offers no move after Planning', () => {
    for (const status of AFTER_PLANNING)
      expect(canChangeLines(status, true)).toBe(false);
    expect(canChangeLines('PLANNING', true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-ITM-06.7 from Confirmed on, rows have no grip and no selection', () => {
  it('shows the grip and selection in Planning only', () => {
    expect(showsGrip('PLANNING', true)).toBe(true);
    expect(showsGrip('PLANNING', false)).toBe(false);
    for (const status of AFTER_PLANNING) {
      expect(showsGrip(status, true)).toBe(false);
      expect(selectionEnabled(status, true)).toBe(false);
    }
  });
});

describe('OMS-REG-PRCM-ITM-06.8 Move up is disabled on line 1, Move down on the last', () => {
  it('disables the move past either end', () => {
    const lines = linesOf(4);
    expect(moveOneTarget(actedOn(['l1'], lines), 4, 'up')).toBeUndefined();
    expect(moveOneTarget(actedOn(['l1'], lines), 4, 'down')).toBe(2);
    expect(moveOneTarget(actedOn(['l4'], lines), 4, 'down')).toBeUndefined();
    expect(moveOneTarget(actedOn(['l4'], lines), 4, 'up')).toBe(3);
  });
});

describe('OMS-REG-PRCM-ITM-06.13 Move up and Move down say why they are disabled', () => {
  const lines = linesOf(4);

  it('says one line moves at a time when several are selected', () => {
    const acted = actedOn(['l2', 'l3'], lines);
    for (const direction of ['up', 'down'] as const)
      expect(moveOneReason(acted, 2, 4, direction)).toBe(
        'Several lines are selected. Select one line to move it one place.'
      );
  });

  it('says the selection is hidden when the search or Show hides every selected line', () => {
    // l2 is selected, but the list shows only l1 and l3.
    const shown = [lines[0], lines[2]];
    expect(moveOneReason(actedOn(['l2'], shown), 1, 4, 'up')).toBe(
      "The selected line is hidden by the search or Show, so there's nothing to move."
    );
    expect(moveOneReason(actedOn(['l2', 'l4'], shown), 2, 4, 'down')).toBe(
      "The selected lines are hidden by the search or Show, so there's nothing to move."
    );
  });

  it('says the first line cannot move up and the last cannot move down', () => {
    expect(moveOneReason(actedOn(['l1'], lines), 1, 4, 'up')).toBe(
      "This is the first line, so it can't move up."
    );
    expect(moveOneReason(actedOn(['l4'], lines), 1, 4, 'down')).toBe(
      "This is the last line, so it can't move down."
    );
  });

  it('gives no reason while the line can move, or with nothing selected', () => {
    expect(moveOneReason(actedOn(['l1'], lines), 1, 4, 'down')).toBeUndefined();
    expect(moveOneReason(actedOn(['l4'], lines), 1, 4, 'up')).toBeUndefined();
    expect(moveOneReason(actedOn(['l2'], lines), 1, 4, 'up')).toBeUndefined();
    // One shown line acted on, with another selected but hidden: it moves.
    expect(
      moveOneReason(actedOn(['l2', 'l4'], [lines[1]]), 2, 4, 'up')
    ).toBeUndefined();
    expect(moveOneReason([], 0, 4, 'up')).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-06.12 Move to line… is disabled, saying why, while every line is selected', () => {
  it('says every line is selected when the selection is the whole tender', () => {
    expect(moveToLineReason(4, 4, 4)).toBe(
      "Every line is selected, so there's nowhere to move them to."
    );
    expect(moveToLineReason(1, 1, 1)).toBe(
      "The only line is selected, so there's nowhere to move it to."
    );
  });

  it('is not disabled for this while any line is left out', () => {
    expect(moveToLineReason(3, 3, 4)).toBeUndefined();
    expect(moveToLineReason(1, 1, 2)).toBeUndefined();
    // Every line selected, one hidden by a search: two of three are acted on.
    expect(moveToLineReason(2, 3, 3)).toBeUndefined();
    // Nothing selected: the bar isn't shown.
    expect(moveToLineReason(0, 0, 4)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-06.14 Move to line… says why it is disabled while the search or Show hides every selected line', () => {
  it('says the selection is hidden', () => {
    expect(moveToLineReason(0, 1, 4)).toBe(
      "The selected line is hidden by the search or Show, so there's nothing to move."
    );
    expect(moveToLineReason(0, 2, 4)).toBe(
      "The selected lines are hidden by the search or Show, so there's nothing to move."
    );
  });
});

describe('OMS-REG-PRCM-ITM-05.10 Delete says why it is disabled while the search or Show hides every selected line', () => {
  it('says the selection is hidden', () => {
    expect(deleteLinesReason(0, 1)).toBe(
      "The selected line is hidden by the search or Show, so there's nothing to delete."
    );
    expect(deleteLinesReason(0, 2)).toBe(
      "The selected lines are hidden by the search or Show, so there's nothing to delete."
    );
  });

  it('gives Delete no reason while a shown line is acted on, or with nothing selected', () => {
    expect(deleteLinesReason(1, 2)).toBeUndefined();
    expect(deleteLinesReason(4, 4)).toBeUndefined();
    expect(deleteLinesReason(0, 0)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-10.1 Export has one row per line, the line number then the template columns', () => {
  it('writes the lines in line-number order', () => {
    const rows = itemsExportRows([zinc, amoxicillin, paracetamol]);
    expect(rows.map(row => row[0])).toEqual([1, 2, 3]);
    expect(itemsExportHeaders()).toEqual([
      LINE_NUMBER_HEADING,
      ...TEMPLATE_HEADINGS,
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-10.2 each export row has the line values', () => {
  it('has the code, name, specifications, unit, pack size, total, conditions and comment', () => {
    expect(TEMPLATE_HEADINGS).toEqual([
      'Item code',
      'Item name',
      'Product specifications',
      'Unit',
      'Preferred pack size',
      'Total quantity',
      'Conditions',
      'Comments',
    ]);
    const exported = line({
      lineNumber: 1,
      itemCode: 'AMX250',
      itemName: 'Amoxicillin 250mg',
      productSpecifications: 'WHO PQ',
      unitName: 'tube',
      packSize: 100,
      numberOfPacks: 380,
      totalQuantity: 38000,
      supplyConditions: '24 months',
      internalComment: 'Ask finance',
      estimatedPricePerUnit: 1.25,
    });
    expect(itemsExportRows([exported])).toEqual([
      [
        1,
        'AMX250',
        'Amoxicillin 250mg',
        'WHO PQ',
        'tube',
        100,
        38000,
        '24 months',
        'Ask finance',
      ],
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-10.3 Download items list is available at every status, disabled with no lines', () => {
  it('is disabled only while there are no lines, whatever the status', () => {
    expect(itemsDownloadDisabled([])).toBe(true);
    expect(itemsDownloadDisabled([amoxicillin])).toBe(false);
    expect(itemsToCsv([])).toBeNull();
    // Nothing about the download depends on the status.
    for (const _status of STATUSES)
      expect(itemsToCsv([amoxicillin])).not.toBeNull();
    expect(commonEn['tender.items.download-list']).toBe('Download items list');
  });
});

describe("OMS-REG-PRCM-ITM-10.5 a failed read of the tender's lines says so", () => {
  it('is disabled with the unread line, unlike a tender with no lines', () => {
    expect(itemsDownload(null)).toEqual({
      lines: [],
      disabled: true,
      unread: true,
    });
    // No lines, or a read still pending: disabled, with nothing to explain.
    expect(itemsDownload([])).toEqual({
      lines: [],
      disabled: true,
      unread: false,
    });
    expect(itemsDownload(undefined)).toEqual({
      lines: [],
      disabled: true,
      unread: false,
    });
    expect(itemsDownload([amoxicillin])).toEqual({
      lines: [amoxicillin],
      disabled: false,
      unread: false,
    });
    expect(commonEn['tender.items.download-list-unread']).toBe(
      "The tender's items could not be read. Close this window and open it again to try again."
    );
  });
});

describe('OMS-REG-PRCM-ITM-10.4 an exported file imports as it is, without the estimated price', () => {
  it('reads back under the template headings, with no estimated price column', () => {
    const exported = line({
      itemCode: 'AMX250',
      itemName: 'Amoxicillin, 250mg "caps"',
      packSize: 100,
      totalQuantity: 38000,
      estimatedPricePerUnit: 1.25,
    });
    const csv = itemsToCsv([exported])!;
    const [headings, row] = parseCsv(csv);
    expect(headings).toEqual([LINE_NUMBER_HEADING, ...TEMPLATE_HEADINGS]);
    const cell = (heading: string) => row[headings.indexOf(heading)];
    expect(cell('Item code')).toBe('AMX250');
    expect(cell('Item name')).toBe('Amoxicillin, 250mg "caps"');
    expect(cell('Preferred pack size')).toBe('100');
    expect(cell('Total quantity')).toBe('38000');
    expect(row).not.toContain('1.25');
  });
});

describe('OMS-REG-PRCM-01.6 each line has a line number no other line of its tender has', () => {
  it('shows each line under its own number', () => {
    const shown = visibleLines(linesOf(4), DEFAULT_FILTER);
    const numbers = shown.map(l => lineColumnValue(l, 'lineNumber'));
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});

describe('OMS-REG-PRCM-01.7 the same item can be on two lines', () => {
  it('lists both lines for the same item, each marked as a duplicate', () => {
    const first = line({
      itemId: 'amx',
      itemCode: 'AMX',
      lineNumber: 1,
      isDuplicate: true,
      duplicateLineNumbers: [2],
    });
    const second = line({
      itemId: 'amx',
      itemCode: 'AMX',
      lineNumber: 2,
      isDuplicate: true,
      duplicateLineNumbers: [1],
    });
    expect(ids(visibleLines([first, second], DEFAULT_FILTER))).toEqual(
      ids([first, second])
    );
    expect(duplicateBadge(first)).toBe('Also on line 2');
    expect(duplicateBadge(second)).toBe('Also on line 1');
  });
});

// The line's name, unit and specifications are the server's: the item
// record's current ones in Planning, the ones kept at confirmation after.
// The row shows the line's, never anything read off the item record.
const confirmedLine = line({
  itemCode: 'AMX250',
  itemName: 'Amoxicillin 250mg (as confirmed)',
  unitName: 'capsule (as confirmed)',
  productSpecifications: 'BP 2020 (as confirmed)',
});

describe('OMS-REG-PRCM-03.6 after confirmation the line keeps its item name', () => {
  it('shows the line’s kept name', () => {
    expect(shownItemDetails(confirmedLine).name).toBe(
      'Amoxicillin 250mg (as confirmed)'
    );
    expect(lineColumnValue(confirmedLine, 'itemName')).toBe(
      'Amoxicillin 250mg (as confirmed)'
    );
    expect(deleteListing([confirmedLine])[0]).toContain('(as confirmed)');
  });
});

describe('OMS-REG-PRCM-03.7 after confirmation the line keeps its unit', () => {
  it('shows the line’s kept unit', () => {
    expect(lineColumnValue(confirmedLine, 'unitName')).toBe(
      'capsule (as confirmed)'
    );
    expect(itemsExportRows([confirmedLine])[0][4]).toBe(
      'capsule (as confirmed)'
    );
  });
});

describe('OMS-REG-PRCM-03.9 the item code is the item record’s current code', () => {
  it('shows the code the server gives for the item now', () => {
    expect(lineColumnValue(confirmedLine, 'itemCode')).toBe('AMX250');
    expect(itemsExportRows([confirmedLine])[0][1]).toBe('AMX250');
  });
});

describe('OMS-REG-PRCM-03.10 during Planning the line shows the item’s current name', () => {
  it('shows whatever name the server gives the line, and searches it', () => {
    const renamed = line({
      itemName: 'Amoxicillin 250mg capsules',
      itemCode: 'AMX',
    });
    expect(lineColumnValue(renamed, 'itemName')).toBe(
      'Amoxicillin 250mg capsules'
    );
    expect(ids(visibleLines([renamed], { codeOrName: 'capsules' }))).toEqual([
      renamed.id,
    ]);
  });
});

describe('OMS-REG-PRCM-03.11 after returning to Planning the line follows the item again', () => {
  it('shows the new name once the server gives it, with no copy of its own', () => {
    const before = line({ id: 'same', itemName: 'Kept name' });
    const after = { ...before, itemName: 'Renamed item' };
    expect(lineColumnValue(before, 'itemName')).toBe('Kept name');
    expect(lineColumnValue(after, 'itemName')).toBe('Renamed item');
    expect(showsLineLockedNotice('PLANNING')).toBe(false);
  });
});

describe('OMS-REG-PRCM-ITM-12.13 at Confirmed, the disabled Add items says items are locked when pressed', () => {
  it('is disabled only at Confirmed, where it is shown', () => {
    expect(showsAddItems('CONFIRMED', true)).toBe(true);
    expect(canChangeLines('CONFIRMED', true)).toBe(false);
  });

  it('reads "Items are locked once the tender is confirmed." at Confirmed, and nothing while it can be pressed', () => {
    expect(addItemsReason('CONFIRMED', true)).toBe(
      'Items are locked once the tender is confirmed.'
    );
    expect(addItemsReason('PLANNING', true)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-12.3 a planning tender with no lines shows the ways to add items in place of the table', () => {
  it('shows them while there are no lines, in Planning, to a user who can add', () => {
    expect(showsAddChoices([], 'PLANNING', true)).toBe(true);
    expect(showsAddChoices([amoxicillin], 'PLANNING', true)).toBe(false);
  });

  it('says what to do, and names each way as Add items does', () => {
    expect(commonEn['tender.items.add-heading']).toBe(
      'Add the items for this tender'
    );
    expect(commonEn['tender.items.add-from-spreadsheet']).toBe(
      'From a spreadsheet'
    );
    expect(commonEn['tender.items.add-one-at-a-time']).toBe('One at a time');
  });

  it('says to press Add items, with Add items set apart so it can be bold', () => {
    expect(tAround('tender.items.add-lead-with-button', 'addItems')).toEqual([
      'Press ',
      ' above and choose one of these:',
    ]);
    expect(commonEn['tender.items.add-items']).toBe('Add items');
  });
});

describe('OMS-REG-PRCM-ITM-12.6 a file dropped on the empty page opens the import review', () => {
  const transfer = (types: string[]) => ({ types });

  it('takes a drag carrying files, not a row or text being dragged', () => {
    expect(carriesFiles(transfer(['Files']))).toBe(true);
    expect(carriesFiles(transfer(['text/plain']))).toBe(false);
    expect(carriesFiles(null)).toBe(false);
  });

  it('says it will take the file while one is over the page', () => {
    expect(commonEn['tender.items.drop-file']).toBe(
      'Drop the file to add its items'
    );
  });
});

describe('OMS-REG-PRCM-ITM-12.8 with no lines the toolbar holds only Add items', () => {
  it('drops the search and Show while the empty page shows, and brings them back with the first line', () => {
    // The toolbar shows the filter bar exactly when the empty page doesn't.
    expect(showsAddChoices([], 'PLANNING', true)).toBe(true);
    expect(showsAddChoices([amoxicillin], 'PLANNING', true)).toBe(false);
    expect(showsAddItems('PLANNING', true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-ITM-12.9 at Confirmed, Add items is disabled, saying that returning the tender to Planning lets items be added', () => {
  it('is shown, disabled, while the tender can be returned to Planning', () => {
    expect(showsAddItems('CONFIRMED', true)).toBe(true);
    expect(canChangeLines('CONFIRMED', true)).toBe(false);
    expect(commonEn['tender.items.add-disabled-reason']).toBe(
      'To add items, return the tender to Planning from the Source tab.'
    );
  });

  it('is enabled in Planning, and shown only to a user who can edit tenders', () => {
    expect(showsAddItems('PLANNING', true)).toBe(true);
    expect(canChangeLines('PLANNING', true)).toBe(true);
    expect(showsAddItems('PLANNING', false)).toBe(false);
    expect(showsAddItems('CONFIRMED', false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-ITM-12.11 once the tender is marked as sent, Add items is not shown', () => {
  it('is gone from Advertised on, when the tender can no longer return to Planning', () => {
    for (const status of AFTER_PLANNING.filter(
      status => status !== 'CONFIRMED'
    ))
      expect(showsAddItems(status, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-ITM-12.14 once the upload to Health Supply Hub has started, Add items is not shown', () => {
  it('is gone at Confirmed once the upload has started, as the tender can no longer return to Planning', () => {
    expect(showsAddItems('CONFIRMED', true, true)).toBe(false);
  });

  it('stays, disabled, at Confirmed before the upload starts', () => {
    expect(showsAddItems('CONFIRMED', true, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-ITM-12.12 the empty page is not shown at any status after Planning', () => {
  it('shows the ways to add only in Planning', () => {
    for (const status of AFTER_PLANNING)
      expect(showsAddChoices([], status, true)).toBe(false);
  });
});
