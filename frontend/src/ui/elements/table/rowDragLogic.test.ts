import { describe, expect, it } from 'vitest';
import { clampDraggedTop, dragLayout, slotTop } from './rowDragLogic';

// Four rows 40 tall, one under another from the top.
const rows = [0, 40, 80, 120].map(top => ({ top, height: 40 }));

describe('clampDraggedTop', () => {
  it('follows the pointer between the first and last places', () => {
    expect(clampDraggedTop(rows, 1, 55)).toBe(55);
  });

  it('stops at the first and last places rather than following the pointer past them', () => {
    expect(clampDraggedTop(rows, 1, -100)).toBe(0);
    expect(clampDraggedTop(rows, 1, 500)).toBe(120);
  });
});

// OMS-REG-PRCM-ITM-06.10: the rows a dragged row passes move out of its way.
describe('dragLayout', () => {
  it('leaves every other row in place while the dragged row is near its own', () => {
    expect(dragLayout(rows, 1, 50)).toEqual({ slot: 1, shifts: [0, 10, 0, 0] });
  });

  it('steps the rows a dragged row has passed down into the space it left', () => {
    // Row 3 carried up, its top above the middles of rows 0, 1 and 2.
    expect(dragLayout(rows, 3, 10)).toEqual({
      slot: 0,
      shifts: [40, 40, 40, -110],
    });
  });

  it('steps the rows it has passed going down up into the space it left', () => {
    // Row 0 carried down past rows 1 and 2.
    expect(dragLayout(rows, 0, 90)).toEqual({
      slot: 2,
      shifts: [90, -40, -40, 0],
    });
  });

  it('reaches the last place and the first, where it is held level with the end row', () => {
    const bottom = clampDraggedTop(rows, 0, 500);
    expect(dragLayout(rows, 0, bottom).slot).toBe(3);
    const top = clampDraggedTop(rows, 3, -500);
    expect(dragLayout(rows, 3, top).slot).toBe(0);
  });

  it("passes a row below once its bottom edge crosses that row's middle, and a row above once its top edge does", () => {
    expect(dragLayout(rows, 0, 19).slot).toBe(0);
    expect(dragLayout(rows, 0, 21).slot).toBe(1);
    expect(dragLayout(rows, 3, 101).slot).toBe(3);
    expect(dragLayout(rows, 3, 99).slot).toBe(2);
  });

  it('reaches the last place when the last row is shorter than the dragged one', () => {
    const uneven = [
      { top: 0, height: 41 },
      { top: 41, height: 41 },
      { top: 82, height: 40 },
    ];
    expect(dragLayout(uneven, 0, clampDraggedTop(uneven, 0, 500)).slot).toBe(2);
  });
});

describe('slotTop', () => {
  it('is the top of the row it lands in place of, for rows of one height', () => {
    expect(slotTop(rows, 3, 0)).toBe(0);
    expect(slotTop(rows, 0, 2)).toBe(80);
    expect(slotTop(rows, 1, 1)).toBe(40);
  });

  it('adds up the heights of the rows above it, for rows of different heights', () => {
    const mixed = [
      { top: 0, height: 40 },
      { top: 40, height: 80 },
      { top: 120, height: 40 },
    ];
    // The last row moved above the tall one: below the first row.
    expect(slotTop(mixed, 2, 1)).toBe(40);
    // The first row moved to the end: below the other two.
    expect(slotTop(mixed, 0, 2)).toBe(120);
  });
});
