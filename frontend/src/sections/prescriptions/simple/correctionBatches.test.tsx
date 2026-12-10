/*
 * When Correct the stock reads a medicine's batches (rules › correcting the
 * stock). A `.test.tsx` because this is reactivity: the node project resolves
 * solid-js to its server build, where nothing tracks (vitest.workspace.ts §
 * projects).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';

const graphqlFetch = vi.fn();
vi.mock('@/api/graphql', () => ({
  graphqlFetch: (...args: unknown[]) => graphqlFetch(...args),
}));

const { createCorrectionBatches } = await import('./correctionBatches');

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const watch = (stock: number, itemId = 'item-a') => {
  graphqlFetch.mockResolvedValue({
    kind: 'success',
    data: { stockLines: { __typename: 'StockLineConnector', nodes: [] } },
  });
  // equals: false, as a stock recomputed from a line's amount publishes again
  // on every keystroke even when the figure is the same.
  const [units, setUnits] = createSignal(stock, { equals: false });
  const [item, setItem] = createSignal(itemId);
  let read: () => unknown = () => undefined;
  const dispose = createRoot(disposeRoot => {
    read = createCorrectionBatches({
      storeId: 'store',
      get itemId() {
        return item();
      },
      get wanted() {
        return units() <= 0;
      },
    });
    return disposeRoot;
  });
  return { setUnits, setItem, read: () => read(), dispose };
};

afterEach(() => graphqlFetch.mockReset());

describe('reading the batches for Correct the stock', () => {
  // OMS-REG-DIS-12.432
  it('reads them once with none in stock, however often the stock is worked out again', async () => {
    const { setUnits, read, dispose } = watch(0);
    await settle();
    for (let i = 0; i < 5; i++) setUnits(0);
    // A different figure, still none to give: the same medicine to check.
    setUnits(-2);
    await settle();
    expect(graphqlFetch).toHaveBeenCalledTimes(1);
    expect(read()).toEqual([]);
    dispose();
  });

  it('does not read them while the system shows some in stock', async () => {
    const { setUnits, dispose } = watch(12);
    setUnits(5);
    await settle();
    expect(graphqlFetch).not.toHaveBeenCalled();
    dispose();
  });

  // OMS-REG-DIS-12.432
  it('while reading them again, gives nothing rather than the earlier read', async () => {
    const { setUnits, read, dispose } = watch(0);
    await settle();
    expect(read()).toEqual([]);
    // Stock arrives, then is dispensed back to none: read again.
    setUnits(5);
    let answer: (value: unknown) => void = () => undefined;
    graphqlFetch.mockReturnValueOnce(
      new Promise(resolve => (answer = resolve))
    );
    setUnits(0);
    await settle();
    expect(graphqlFetch).toHaveBeenCalledTimes(2);
    expect(read()).toBeUndefined();
    const fresh = [{ id: 'batch' }];
    answer({
      kind: 'success',
      data: { stockLines: { __typename: 'StockLineConnector', nodes: fresh } },
    });
    await settle();
    expect(read()).toEqual(fresh);
    dispose();
  });

  it('reads them again for another medicine', async () => {
    const { setItem, dispose } = watch(0);
    await settle();
    setItem('item-b');
    await settle();
    expect(graphqlFetch).toHaveBeenCalledTimes(2);
    expect(graphqlFetch.mock.calls[1]?.[1]).toEqual({
      storeId: 'store',
      itemId: 'item-b',
    });
    dispose();
  });
});
