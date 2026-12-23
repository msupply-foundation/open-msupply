import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LINE_SORT,
  grandTotal,
  isServerSortKey,
  linesVariables,
  monthsThreshold,
  wireFilter,
} from './internalOrderLines';

// spec/internal-orders contract › server-paginated line table: the table reads
// one page of lines, sorted and filtered by the server.
describe('linesVariables', () => {
  it('narrows the table filter to this order and reads the page asked for', () => {
    expect(
      linesVariables(
        'store-1',
        'order-1',
        3,
        {
          filter: { itemCodeOrName: { like: 'amox' } },
          sort: { key: 'monthsOfStock', desc: true },
        },
        { offset: 50, first: 50 }
      )
    ).toEqual({
      storeId: 'store-1',
      requisitionId: 'order-1',
      filter: {
        requisitionId: { equalTo: 'order-1' },
        itemCodeOrName: { like: 'amox' },
      },
      sort: [{ key: 'monthsOfStock', desc: true }],
      page: { offset: 50, first: 50 },
    });
  });

  // The screen passes its whole URL state as the page; only offset and first
  // may reach PaginationInput, or the server refuses the read.
  it('sends only offset and first as the page', () => {
    const state = {
      filter: {},
      sort: { key: 'itemName', desc: false },
      offset: 10,
      first: 10,
    };
    expect(linesVariables('store-1', 'order-1', 3, state, state).page).toEqual({
      offset: 10,
      first: 10,
    });
  });

  // OMS-REG-PLG-02.10: the server can't sort by a plugin's data, so a plugin
  // column's sort reads every line under the filter, in the default order, for
  // the browser to sort.
  it('reads every line in the default order under a plugin column sort', () => {
    const variables = linesVariables(
      'store-1',
      'order-1',
      3,
      {
        filter: { hideZeroRequested: true },
        sort: { key: 'my-plugin:stock-level', desc: true },
      },
      { offset: 50, first: 50 }
    );
    expect(variables.sort).toEqual([DEFAULT_LINE_SORT]);
    expect(variables.page).toBeUndefined();
    expect(variables.filter.requestedQuantity).toEqual({ notEqualTo: 0 });
  });
});

describe('wireFilter', () => {
  // The search and hide-over-minimum chips are on the bar from the start, but
  // filter nothing until typed or ticked.
  it('leaves empty and unticked filters out', () => {
    expect(
      wireFilter(
        'order-1',
        {
          itemCodeOrName: null,
          hideOverMinimum: null,
          hideZeroRequested: null,
        },
        3
      )
    ).toEqual({ requisitionId: { equalTo: 'order-1' } });
    expect(
      wireFilter('order-1', { itemCodeOrName: { like: '  ' } }, 3)
    ).toEqual({ requisitionId: { equalTo: 'order-1' } });
  });

  // OMS-REG-REPL-04.105: hide-zero hides the lines requesting nothing.
  it('hides zero-requested lines on the server', () => {
    expect(
      wireFilter('order-1', { hideZeroRequested: true }, 3).requestedQuantity
    ).toEqual({ notEqualTo: 0 });
  });

  it('hides stock over minimum by months of stock under the threshold', () => {
    expect(
      wireFilter('order-1', { hideOverMinimum: true }, 2).monthsOfStock
    ).toEqual({ lessThan: 2 });
  });
});

describe('monthsThreshold', () => {
  it('is the order minimum, or its target where no minimum is set', () => {
    expect(monthsThreshold({ minMonthsOfStock: 2, maxMonthsOfStock: 6 })).toBe(
      2
    );
    expect(monthsThreshold({ minMonthsOfStock: 0, maxMonthsOfStock: 6 })).toBe(
      6
    );
  });
});

describe('isServerSortKey', () => {
  it('tells a server sort key from a plugin column id', () => {
    expect(isServerSortKey('targetStock')).toBe(true);
    expect(isServerSortKey('my-plugin:stock-level')).toBe(false);
    expect(isServerSortKey('toString')).toBe(false);
  });
});

// rules › indicative pricing: price per unit × requested quantity, summed.
describe('grandTotal', () => {
  it('sums price × requested quantity, a line without a price adding nothing', () => {
    expect(
      grandTotal([
        { pricePerUnit: 2.5, requestedQuantity: 4 },
        { pricePerUnit: null, requestedQuantity: 10 },
        { pricePerUnit: 1, requestedQuantity: 0 },
      ])
    ).toBe(10);
  });
});
