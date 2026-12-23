import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LINE_SORT,
  grandTotal,
  linesVariables,
  noSupplyYet,
} from './requisitionLines';

// spec/requisitions rules › server-paginated line table: the table reads one
// page of lines, sorted and filtered by the server.
describe('linesVariables', () => {
  it('narrows the table filter to this requisition and reads the page asked for', () => {
    expect(
      linesVariables(
        'store-1',
        'req-1',
        {
          filter: { itemCodeOrName: { like: 'amox' } },
          sort: [{ key: 'remainingQuantityToSupply', desc: true }],
        },
        { offset: 50, first: 50 }
      )
    ).toEqual({
      storeId: 'store-1',
      requisitionId: 'req-1',
      filter: {
        itemCodeOrName: { like: 'amox' },
        requisitionId: { equalTo: 'req-1' },
      },
      sort: [{ key: 'remainingQuantityToSupply', desc: true }],
      page: { offset: 50, first: 50 },
    });
  });

  // OMS-REG-DIST-06.11: the empty search chip is on the bar from the start,
  // but filters nothing until typed.
  it('leaves an empty search chip out of the filter', () => {
    const variables = linesVariables(
      'store-1',
      'req-1',
      { filter: { itemCodeOrName: null }, sort: DEFAULT_LINE_SORT },
      { offset: 0, first: 20 }
    );
    expect(variables.filter).toEqual({ requisitionId: { equalTo: 'req-1' } });
  });

  it('sorts by item name ascending by default (S2 › columns)', () => {
    expect(DEFAULT_LINE_SORT).toEqual([{ key: 'itemName', desc: false }]);
  });
});

// rules › raising a shipment: the footer preselects Create shipment while no
// line has a supply quantity. The read gives the line with the most to supply.
describe('noSupplyYet', () => {
  it('is true when the largest supply quantity is zero', () => {
    expect(noSupplyYet([{ supplyQuantity: 0 }])).toBe(true);
  });

  it('is true on a requisition with no lines', () => {
    expect(noSupplyYet([])).toBe(true);
  });

  it('is false once any line has something to supply', () => {
    expect(noSupplyYet([{ supplyQuantity: 3 }])).toBe(false);
  });
});

// rules › pricing: Σ price per unit × units to supply; a priceless line adds
// nothing.
describe('grandTotal', () => {
  it('prices the units to supply, skipping lines without a price', () => {
    expect(
      grandTotal([
        { pricePerUnit: 2.5, supplyQuantity: 4 },
        { pricePerUnit: null, supplyQuantity: 100 },
        { pricePerUnit: 1, supplyQuantity: 0 },
        { supplyQuantity: 7 },
      ])
    ).toBe(10);
  });

  it('is zero with no lines', () => {
    expect(grandTotal([])).toBe(0);
  });
});
