import { beforeEach, describe, expect, it, vi } from 'vitest';
import { graphqlFetch } from '@/api/graphql';
import { buildAddPreview, figureInMode } from './requisitionLineEdit';

// The requisition line editor's "Our stock on hand" (OMS-REG-DIST-06.49,
// #2795): the same figure
// as the line table's column — stock ON HAND, at the table's display rounding
// — in add mode and edit mode alike. graphqlFetch is mocked at the module
// seam; the mock's answer is the subject's input.

vi.mock('@/api/graphql', () => ({ graphqlFetch: vi.fn() }));
const fetchMock = vi.mocked(graphqlFetch);

describe('figureInMode', () => {
  it('leaves a part-unit stock figure for the display rounding, never rounding it up', () => {
    // 1,307.1 units on hand showed as 1,308 — more than the store holds.
    expect(figureInMode(1307.1, 'units', 1)).toBe(1307.1);
  });

  it('re-expresses in packs without rounding up', () => {
    expect(figureInMode(1307.1, 'packs', 10)).toBeCloseTo(130.71);
  });

  it('rounds up only when asked (AMC, as the table AMC column does)', () => {
    expect(figureInMode(10.2, 'units', 1, true)).toBe(11);
    expect(figureInMode(25, 'packs', 10, true)).toBe(3);
  });
});

describe('buildAddPreview', () => {
  beforeEach(() => fetchMock.mockReset());

  it('previews our stock ON HAND, not the available stock', async () => {
    // 1,307.1 on hand, of which 1,192.1 is available (the rest reserved on
    // another shipment): add mode showed the available figure.
    fetchMock.mockResolvedValue({
      kind: 'success',
      data: {
        items: {
          __typename: 'ItemConnector',
          nodes: [
            {
              id: 'item-a',
              code: 'A1',
              name: 'Item A',
              unitName: 'tablet',
              defaultPackSize: 10,
              doses: 0,
              isVaccine: false,
              stats: { stockOnHand: 1307.1, availableStockOnHand: 1192.1 },
            },
          ],
        },
      },
    } as never);

    const preview = await buildAddPreview('store-1', 'item-a', 'line-1');

    expect(preview?.ourStockOnHand).toBe(1307.1);
    expect(preview?.isNew).toBe(true);
  });
});
