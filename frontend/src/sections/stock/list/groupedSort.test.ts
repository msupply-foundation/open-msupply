import { describe, expect, it } from 'vitest';
import { flatSort, groupedSort } from './groupedSort';

// spec/stock S1 › grouped view: one sort, read for whichever list is showing.

const fallback = [{ key: 'itemName' as const, desc: false }];

describe('flatSort', () => {
  it('passes a line sort through', () => {
    expect(flatSort({ key: 'expiryDate', desc: true }, fallback)).toEqual([
      { key: 'expiryDate', desc: true },
    ]);
  });
  it('falls back when the sort is a group total, which no line has', () => {
    expect(flatSort({ key: 'totalValue', desc: true }, fallback)).toEqual(
      fallback
    );
  });
  it('falls back when there is no sort', () => {
    expect(flatSort(undefined, fallback)).toEqual(fallback);
  });
});

describe('groupedSort', () => {
  it('sorts the groups by a total, lines soonest-expiring first', () => {
    expect(groupedSort({ key: 'stockOnHand', desc: true })).toEqual({
      sort: [{ key: 'stockOnHand', desc: true }],
      lineSort: [{ key: 'expiryDate', desc: false }],
    });
  });
  it('sorts the groups by item name or code', () => {
    expect(groupedSort({ key: 'itemCode', desc: true }).sort).toEqual([
      { key: 'itemCode', desc: true },
    ]);
  });
  it('sorts only the lines by pack quantity, which is in no one unit across an item', () => {
    expect(groupedSort({ key: 'numberOfPacks', desc: true })).toEqual({
      sort: [{ key: 'itemName', desc: false }],
      lineSort: [{ key: 'numberOfPacks', desc: true }],
    });
  });
  it('sorts the lines within each group by a column only a line has', () => {
    expect(groupedSort({ key: 'batch', desc: true })).toEqual({
      sort: [{ key: 'itemName', desc: false }],
      lineSort: [{ key: 'batch', desc: true }],
    });
  });
  it('defaults to item name, lines soonest-expiring first', () => {
    expect(groupedSort(undefined)).toEqual({
      sort: [{ key: 'itemName', desc: false }],
      lineSort: [{ key: 'expiryDate', desc: false }],
    });
  });
});
