import { describe, expect, it } from 'vitest';
import {
  displayedRows,
  groupLabelColumnId,
  groupPositions,
  isGroupSelected,
  isRowGrouped,
} from './rowGroups';

// ui-standards § tables › row groups: a group row is selected when every row
// in it is.
describe('isGroupSelected', () => {
  const group = (canSelect: boolean[], allSelected: boolean) => ({
    subRows: canSelect.map(can => ({ getCanSelect: () => can })),
    getIsAllSubRowsSelected: () => allSelected,
  });
  it('is selected when all its selectable rows are ticked', () => {
    expect(isGroupSelected(group([true, true], true))).toBe(true);
  });
  it('is not selected while a row is unticked', () => {
    expect(isGroupSelected(group([true, true], false))).toBe(false);
  });
  it('is never selected in a table without selection, though TanStack reports all of none ticked', () => {
    expect(isGroupSelected(group([false, false], true))).toBe(false);
  });
});

// ui-standards § tables › row groups: grouping is a table-view choice.
describe('isRowGrouped', () => {
  it('is on when the user turned grouping on in table view', () => {
    expect(isRowGrouped({ groupRows: true }, false)).toBe(true);
    expect(isRowGrouped({ groupRows: true, viewMode: 'table' }, false)).toBe(
      true
    );
  });
  it('is off until the user turns it on', () => {
    expect(isRowGrouped({}, false)).toBe(false);
    expect(isRowGrouped(undefined, false)).toBe(false);
  });
  it('is off in card view, which never groups', () => {
    expect(isRowGrouped({ groupRows: true, viewMode: 'card' }, false)).toBe(
      false
    );
  });
  it('is off on a compact screen, which always shows cards', () => {
    expect(isRowGrouped({ groupRows: true, viewMode: 'table' }, true)).toBe(
      false
    );
  });
});

// ui-standards § tables › grouped rows: a grouped column shows a value once per
// run of equal consecutive values, its cells joined across the run.

const flags = (values: unknown[]) =>
  groupPositions(values).map(
    p => `${p.continuesPrevious ? 'P' : '-'}${p.continuesNext ? 'N' : '-'}`
  );

describe('grouped rows — runs of equal values', () => {
  it('marks a run: the first opens it, the rest continue it, all but the last join the next', () => {
    expect(flags(['a', 'b', 'b', 'b', 'c'])).toEqual([
      '--',
      '-N',
      'PN',
      'P-',
      '--',
    ]);
  });
  it('groups only consecutive rows — a value seen again later starts a new run', () => {
    expect(flags(['a', 'b', 'a'])).toEqual(['--', '--', '--']);
  });
  it('never groups empty values', () => {
    expect(flags(['', '', null, undefined, undefined])).toEqual([
      '--',
      '--',
      '--',
      '--',
      '--',
    ]);
  });
  it('compares by text, so a number and its string group', () => {
    expect(flags([6, '6'])).toEqual(['-N', 'P-']);
  });
  it('handles no rows and one row', () => {
    expect(groupPositions([])).toEqual([]);
    expect(flags(['a'])).toEqual(['--']);
  });
});

// ui-standards § tables › row groups: rows gathered under an expandable group
// row; a group of one is drawn as its row.
interface FakeRow {
  id: string;
  getIsGrouped: () => boolean;
  getIsExpanded: () => boolean;
  subRows: FakeRow[];
}
const line = (id: string): FakeRow => ({
  id,
  getIsGrouped: () => false,
  getIsExpanded: () => false,
  subRows: [],
});
const group = (id: string, rows: FakeRow[], expanded = false): FakeRow => ({
  id,
  getIsGrouped: () => true,
  getIsExpanded: () => expanded,
  subRows: rows,
});
const ids = (rows: FakeRow[]) => displayedRows(rows).map(row => row.id);

describe('row groups — the rows drawn', () => {
  it('draws a collapsed group as its group row alone', () => {
    expect(ids([group('g', [line('a'), line('b')])])).toEqual(['g']);
  });
  it('follows an expanded group row with its rows', () => {
    expect(ids([group('g', [line('a'), line('b')], true)])).toEqual([
      'g',
      'a',
      'b',
    ]);
  });
  it('draws a group of one as that row, expanded or not', () => {
    expect(ids([group('g', [line('a')])])).toEqual(['a']);
    expect(ids([group('g', [line('a')], true)])).toEqual(['a']);
  });
  it('keeps ungrouped rows and the order of groups', () => {
    expect(
      ids([line('x'), group('g', [line('a'), line('b')], true), line('y')])
    ).toEqual(['x', 'g', 'a', 'b', 'y']);
  });
});

// ui-standards § tables › row groups: the group row's label leads the first
// figure-free visible column, so hiding or reordering a column never drops it
// and never hides a column's own subtotal.
describe('row groups — where the label sits', () => {
  const col = (id: string, aggregates = false) => ({ id, aggregates });

  it('leads the first visible column when it shows no figure', () => {
    expect(
      groupLabelColumnId([
        col('itemCode'),
        col('itemName'),
        col('numberOfPacks', true),
      ])
    ).toBe('itemCode');
  });
  it('falls to the next column when the grouped column is hidden, so the label and count never vanish', () => {
    // itemCode (the grouped column) hidden → the first visible column leads,
    // and it shows no figure of its own, so the label lands cleanly.
    expect(
      groupLabelColumnId([col('itemName'), col('numberOfPacks', true)])
    ).toBe('itemName');
  });
  it('skips a leading aggregating column so its subtotal is not hidden', () => {
    // An aggregating column is first (e.g. Packs to move): the label skips it
    // and lands on the next figure-free column, keeping the subtotal.
    expect(
      groupLabelColumnId([col('packsToMove', true), col('itemName')])
    ).toBe('itemName');
  });
  it('falls back to the first visible column when every column aggregates', () => {
    // No figure-free column to host the label: it shares the first cell, and
    // the row renderer draws the figure after it so neither is lost.
    expect(
      groupLabelColumnId([col('packsToMove', true), col('totalValue', true)])
    ).toBe('packsToMove');
  });
  it('has no label cell when nothing is visible', () => {
    expect(groupLabelColumnId([])).toBeUndefined();
  });
});
