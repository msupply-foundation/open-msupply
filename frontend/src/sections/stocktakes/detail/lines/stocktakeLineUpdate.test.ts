import { beforeEach, describe, expect, it, vi } from 'vitest';
import { graphqlFetch } from '@/api/graphql';
import { runBatchStocktakeLines } from './stocktakeLineUpdate';

vi.mock('@/api/graphql', () => ({ graphqlFetch: vi.fn() }));
const fetchMock = vi.mocked(graphqlFetch);

// Minimal wire payload: one saved line and one refused. The server reports the
// saved one as a StocktakeLineNode even when it rolled the batch back.
const savedAndRefused = () =>
  ({
    kind: 'success',
    data: {
      batchStocktake: {
        updateStocktakeLines: [
          {
            id: 'saved',
            response: { __typename: 'StocktakeLineNode', id: 'saved' },
          },
          {
            id: 'refused',
            response: {
              __typename: 'UpdateStocktakeLineError',
              error: {
                __typename: 'SnapshotCountCurrentCountMismatchLine',
                description: '',
              },
            },
          },
        ],
      },
    },
  }) as unknown as Awaited<ReturnType<typeof graphqlFetch>>;

const update = [{ id: 'saved' }, { id: 'refused' }];

describe('runBatchStocktakeLines (OMS-REG-INV-03.103)', () => {
  beforeEach(() => fetchMock.mockReset());

  it('commits nothing when an all-or-nothing save has a refused line', async () => {
    fetchMock.mockResolvedValue(savedAndRefused());
    const outcome = await runBatchStocktakeLines('store', { update });
    expect(outcome?.commit).toEqual({
      inserted: [],
      updated: [],
      deletedIds: [],
    });
    expect([...(outcome?.errors ?? [])]).toEqual([
      ['refused', 'SnapshotCountCurrentCountMismatchLine'],
    ]);
  });

  it('keeps the accepted lines when each line stands alone', async () => {
    fetchMock.mockResolvedValue(savedAndRefused());
    const outcome = await runBatchStocktakeLines('store', {
      update,
      continueOnError: true,
    });
    expect(outcome?.commit.updated.map(line => line.id)).toEqual(['saved']);
    expect(outcome?.errors.size).toBe(1);
  });
});
