import { beforeEach, describe, expect, it, vi } from 'vitest';
import { graphqlFetch } from '@/api/graphql';
import { finaliseStocktake } from './stocktakeUpdate';

vi.mock('@/api/graphql', () => ({ graphqlFetch: vi.fn() }));
const fetchMock = vi.mocked(graphqlFetch);

type FetchResult = Awaited<ReturnType<typeof graphqlFetch>>;

// Minimal wire payloads: only what finaliseStocktake reads.
const refused = (error: object) =>
  ({
    kind: 'success',
    data: {
      updateStocktake: {
        __typename: 'UpdateStocktakeError',
        error: { description: '', ...error },
      },
    },
  }) as unknown as FetchResult;

const stocktakeLines = (...ids: string[]) =>
  ({
    kind: 'success',
    data: { stocktakeLines: { nodes: ids.map(id => ({ id })) } },
  }) as unknown as FetchResult;

describe('finaliseStocktake', () => {
  beforeEach(() => fetchMock.mockReset());

  it('marks the lines whose stock is reserved elsewhere (OMS-REG-INV-04.17)', async () => {
    fetchMock
      .mockResolvedValueOnce(
        refused({
          __typename: 'StockLinesReducedBelowZero',
          errors: [{ stockLine: { id: 'stock-a' } }],
        })
      )
      .mockResolvedValueOnce(stocktakeLines('line-a'));

    const result = await finaliseStocktake('store', 'stocktake');

    // The refusal names stock lines; the lookup is scoped to this stocktake.
    expect(fetchMock.mock.calls[1]?.[1]).toEqual({
      storeId: 'store',
      stocktakeId: 'stocktake',
      stockLineIds: ['stock-a'],
    });
    expect(result.kind).toBe('error');
    if (result.kind !== 'error') return;
    expect(result.message).toBe('error.finalise-reduced-below-zero');
    expect([...result.lineErrors]).toEqual([
      ['line-a', 'StockLineReducedBelowZero'],
    ]);
  });

  it('marks the lines whose stock changed since the count (OMS-REG-INV-04.18)', async () => {
    fetchMock.mockResolvedValueOnce(
      refused({
        __typename: 'SnapshotCountCurrentCountMismatch',
        lines: [{ description: '', stocktakeLine: { id: 'line-b' } }],
      })
    );

    const result = await finaliseStocktake('store', 'stocktake');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.kind === 'error' && [...result.lineErrors]).toEqual([
      ['line-b', 'SnapshotCountCurrentCountMismatchLine'],
    ]);
  });

  it('marks no line for a stocktake-wide refusal', async () => {
    fetchMock.mockResolvedValueOnce(
      refused({ __typename: 'StocktakeIsLocked' })
    );

    const result = await finaliseStocktake('store', 'stocktake');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.kind === 'error' && result.lineErrors.size).toBe(0);
  });
});
