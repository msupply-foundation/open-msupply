import { beforeEach, describe, expect, it, vi } from 'vitest';
import { graphqlFetch } from '@/api/graphql';
import {
  buildAddPreview,
  figureInMode,
  myStoreFigures,
  statsForLine,
  statsTabState,
  targetFigures,
  type LineStats,
} from './requisitionLineEdit';

// The requisition line editor's "Our stock on hand" (OMS-REG-DIST-06.51,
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

// The stats-tab charts (OMS-REG-DIST-06.51): the same figures as the figure
// rows and the table, and no chart at all while there are no stats to draw.
const stats = {
  __typename: 'ResponseRequisitionStatsNode',
  responseStoreStats: {
    stockOnHand: 1307.1,
    incomingStock: 2.5,
    stockOnOrder: 0,
    requestedQuantity: 10.4,
    otherRequestedQuantity: 0.6,
  },
  requestStoreStats: {
    stockOnHand: 40.2,
    averageMonthlyConsumption: 10.2,
    maxMonthsOfStock: 3,
    suggestedQuantity: 3.4,
  },
} as LineStats;

describe('myStoreFigures', () => {
  it('shows stock on hand as the table does, not rounded up', () => {
    const figures = myStoreFigures(stats, 'units', 1);
    expect(figures.stockOnHand).toBe(1307.1);
    expect(figures.incomingStock).toBe(2.5);
    expect(figures.requested).toBe(10.4);
    expect(figures.otherRequested).toBe(0.6);
  });

  it('re-expresses in packs without rounding up', () => {
    expect(myStoreFigures(stats, 'packs', 10).stockOnHand).toBeCloseTo(130.71);
  });
});

describe('targetFigures', () => {
  it('rounds only AMC up, as the table AMC column does', () => {
    const figures = targetFigures(stats, 'units', 1);
    expect(figures.amc).toBe(11);
    expect(figures.stockOnHand).toBe(40.2);
    expect(figures.suggested).toBe(3.4);
    expect(figures.maxMonths).toBe(3);
  });
});

describe('statsTabState', () => {
  it('says to save a new line, whatever the read is doing', () => {
    expect(statsTabState(true, 'unresolved', undefined)).toBe('unsaved');
  });

  it('is loading while the read is under way, not showing empty charts', () => {
    expect(statsTabState(false, 'unresolved', undefined)).toBe('loading');
    expect(statsTabState(false, 'pending', undefined)).toBe('loading');
    expect(statsTabState(false, 'refreshing', undefined)).toBe('loading');
  });

  it('has failed when the read finished without stats', () => {
    expect(statsTabState(false, 'ready', undefined)).toBe('failed');
    expect(statsTabState(false, 'errored', undefined)).toBe('failed');
  });

  it('draws the charts once there are stats, including while the same line re-reads them', () => {
    expect(statsTabState(false, 'ready', stats)).toBe('ready');
    expect(statsTabState(false, 'refreshing', stats)).toBe('ready');
  });
});

describe('statsForLine', () => {
  const readForA = { lineId: 'line-a', stats };

  it("gives the stats read for the line that's showing", () => {
    expect(statsForLine(readForA, 'line-a')).toBe(stats);
  });

  it("never gives the previous line's stats while the next line's read is under way", () => {
    // Save & next moves from line A to line B: until B's read comes back the
    // resource still holds A's answer, which must not be drawn under B.
    const shown = statsForLine(readForA, 'line-b');
    expect(shown).toBeUndefined();
    expect(statsTabState(false, 'refreshing', shown)).toBe('loading');
  });

  it('gives nothing before any read has answered', () => {
    expect(statsForLine(undefined, 'line-a')).toBeUndefined();
  });

  it("passes on a failed read for the line that's showing", () => {
    const shown = statsForLine(
      { lineId: 'line-a', stats: undefined },
      'line-a'
    );
    expect(statsTabState(false, 'ready', shown)).toBe('failed');
  });
});
