import { describe, expect, it } from 'vitest';
import { createComputed, createRoot, createSignal } from 'solid-js';
import { createStoreScopedResource } from './storeScopedResource';

/*
 * The resource-path equal-data boundary (kdd/state-management decision 5;
 * kdd/solid-reactivity-pitfalls §16). Two churn sources meet at noSuspense():
 * Solid flips `resource.state` on EVERY load (ready → refreshing → ready)
 * regardless of the value, and a fetcher that derives (sort, parse) rebuilds
 * its array every load. The invariant under test: a refetch that returns
 * structurally equal data notifies NO consumer, and consumers keep the
 * ORIGINAL array reference — that is what makes an unchanged post-sync
 * refresh imperceptible (OMS-REG-SYNC-03.32). A real change still publishes,
 * exactly once.
 */

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
};

type Row = { id: string; priority: number };

// A fetcher that parks every call as a deferred, so tests choose what each
// load returns — including a REBUILT-but-equal array (the vvmStatus /
// tableConfig shape: a fresh `[...nodes].sort()` per load).
const createFetcher = () => {
  const calls: Deferred<Row[] | undefined>[] = [];
  // What each call was asked for, in call order.
  const asked: { storeId: string; background: boolean }[] = [];
  const fetcher = (storeId: string, options?: { background: boolean }) => {
    const d = deferred<Row[] | undefined>();
    calls.push(d);
    asked.push({ storeId, background: options?.background ?? false });
    return d.promise;
  };
  return { calls, asked, fetcher };
};

// Let the fetcher wrapper's and createResource's continuations run (they are
// microtasks queued behind the resolved deferred).
const settle = () => new Promise<void>(r => setTimeout(r));

const rows = (): Row[] => [
  { id: 'stage-2', priority: 2 },
  { id: 'stage-1', priority: 1 },
];

describe('createStoreScopedResource noSuspense identity', () => {
  it('an unchanged refetch notifies nobody and keeps the original array; a real change publishes once', async () => {
    const { calls, fetcher } = createFetcher();
    const res = createStoreScopedResource<Row>(() => 'store-1', fetcher);

    let runs = 0;
    const dispose = createRoot(d => {
      createComputed(() => {
        res.noSuspense();
        runs++;
      });
      return d;
    });
    expect(runs).toBe(1); // pending → []

    calls[0].resolve(rows());
    await settle();
    expect(runs).toBe(2); // first data: one publication
    const original = res.noSuspense();
    expect(original.map(r => r.id)).toEqual(['stage-2', 'stage-1']);

    // Refetch resolving to a REBUILT but structurally equal array: neither the
    // ready → refreshing → ready state churn nor the fresh reference reaches a
    // consumer, and the held array is still the original object.
    const refetching = res.refetch();
    expect(runs).toBe(2); // 'refreshing' flip alone must not notify
    calls[1].resolve(rows());
    await refetching;
    await settle();
    expect(runs).toBe(2);
    expect(res.noSuspense()).toBe(original);

    // A refetch with actually different data publishes, exactly once.
    const changed = res.refetch();
    calls[2].resolve([...rows(), { id: 'stage-3', priority: 3 }]);
    await changed;
    await settle();
    expect(runs).toBe(3);
    expect(res.noSuspense()).toHaveLength(3);
    expect(res.noSuspense()).not.toBe(original);

    dispose();
  });

  it('failed fetches fall back to one stable empty list — no publication for [] → []', async () => {
    const { calls, fetcher } = createFetcher();
    const res = createStoreScopedResource<Row>(() => 'store-1', fetcher);

    let runs = 0;
    const dispose = createRoot(d => {
      createComputed(() => {
        res.noSuspense();
        runs++;
      });
      return d;
    });
    expect(runs).toBe(1);
    const empty = res.noSuspense();

    // First load fails (fetcher → undefined → []): structurally equal to the
    // pending fallback [], so consumers see nothing change.
    calls[0].resolve(undefined);
    await settle();
    expect(runs).toBe(1);
    expect(res.noSuspense()).toBe(empty);

    // A failed refetch mints another fresh [] internally — still no
    // publication, still the same held array.
    const refetching = res.refetch();
    calls[1].resolve(undefined);
    await refetching;
    await settle();
    expect(runs).toBe(1);
    expect(res.noSuspense()).toBe(empty);

    dispose();
  });
});

// What the post-sync refresh relies on (OMS-REG-SYNC-03.31): invalidating
// refetches a cache a screen has read, so the new data reaches it, and costs
// nothing for a cache nobody has read.
describe('createStoreScopedResource invalidate', () => {
  it('refetches a cache that has been read and publishes the new data', async () => {
    const { calls, fetcher } = createFetcher();
    const res = createStoreScopedResource<Row>(() => 'store-1', fetcher);

    const dispose = createRoot(d => {
      createComputed(() => res.noSuspense());
      return d;
    });
    calls[0].resolve(rows());
    await settle();

    res.invalidate();
    expect(calls).toHaveLength(2);
    calls[1].resolve([...rows(), { id: 'stage-3', priority: 3 }]);
    await settle();
    expect(res.noSuspense().map(r => r.id)).toContain('stage-3');

    dispose();
  });

  it('fetches nothing for a cache never read, which loads fresh on its first read', async () => {
    const { calls, fetcher } = createFetcher();
    const res = createStoreScopedResource<Row>(() => 'store-1', fetcher);

    res.invalidate();
    expect(calls).toHaveLength(0);

    const dispose = createRoot(d => {
      createComputed(() => res.noSuspense());
      return d;
    });
    expect(calls).toHaveLength(1);

    dispose();
  });
});

// `loading` means "no list for the current store to show", not "a fetch is in
// flight": the post-sync refresh refetches every read cache on each completed
// run, and pickers and forms gated on `loading` would otherwise blank or
// remount each time (OMS-REG-SYNC-03.32).
describe('createStoreScopedResource loading', () => {
  it('stays false while a read cache refetches its current store, whatever the refetch returns', async () => {
    const { calls, fetcher } = createFetcher();
    const res = createStoreScopedResource<Row>(() => 'store-1', fetcher);

    const seen: boolean[] = [];
    const dispose = createRoot(d => {
      createComputed(() => seen.push(res.loading()));
      return d;
    });
    expect(seen).toEqual([true]); // first load: nothing to show yet

    calls[0].resolve(rows());
    await settle();
    expect(seen).toEqual([true, false]);

    res.invalidate();
    expect(res.loading()).toBe(false);
    calls[1].resolve(rows());
    await settle();

    const saving = res.refetch();
    expect(res.loading()).toBe(false);
    calls[2].resolve([...rows(), { id: 'stage-3', priority: 3 }]);
    await saving;
    await settle();

    // Never read as loading again, and no consumer was woken by the churn.
    expect(seen).toEqual([true, false]);

    dispose();
  });

  it('reads as loading after a store switch until the new store’s list arrives', async () => {
    const { calls, fetcher } = createFetcher();
    const [store, setStore] = createSignal('store-1');
    const res = createStoreScopedResource<Row>(store, fetcher);

    const dispose = createRoot(d => {
      createComputed(() => res.loading());
      return d;
    });
    calls[0].resolve(rows());
    await settle();
    expect(res.loading()).toBe(false);

    setStore('store-2');
    expect(res.loading()).toBe(true);
    calls[1].resolve([{ id: 'other', priority: 1 }]);
    await settle();
    expect(res.loading()).toBe(false);
    expect(res.noSuspense().map(r => r.id)).toEqual(['other']);

    dispose();
  });
});

// A post-sync refetch that fails must leave what's on screen alone: no global
// modal over the open screen (the fetch is a background one), and the list
// already held stays, not an empty one.
describe('createStoreScopedResource failed refetch', () => {
  it('only an invalidate fetches in the background; a first load, a store switch and a refetch report failures', async () => {
    const { calls, asked, fetcher } = createFetcher();
    const [store, setStore] = createSignal('store-1');
    const res = createStoreScopedResource<Row>(store, fetcher);
    const dispose = createRoot(d => {
      createComputed(() => res.noSuspense());
      return d;
    });

    calls[0].resolve(rows());
    await settle();
    res.invalidate();
    calls[1].resolve(rows());
    await settle();
    const refetching = res.refetch();
    calls[2].resolve(rows());
    await refetching;
    setStore('store-2');
    calls[3].resolve(rows());
    await settle();

    expect(asked).toEqual([
      { storeId: 'store-1', background: false },
      { storeId: 'store-1', background: true },
      { storeId: 'store-1', background: false },
      { storeId: 'store-2', background: false },
    ]);

    dispose();
  });

  it('a failed refetch of the same store keeps the list already held', async () => {
    const { calls, fetcher } = createFetcher();
    const res = createStoreScopedResource<Row>(() => 'store-1', fetcher);
    let runs = 0;
    const dispose = createRoot(d => {
      createComputed(() => {
        res.noSuspense();
        runs++;
      });
      return d;
    });
    calls[0].resolve(rows());
    await settle();
    const held = res.noSuspense();
    const runsAfterLoad = runs;

    res.invalidate();
    calls[1].resolve(undefined);
    await settle();

    expect(res.noSuspense()).toBe(held);
    expect(runs).toBe(runsAfterLoad);
    expect(res.loading()).toBe(false);

    dispose();
  });

  it('a failed load after a store switch shows an empty list, not the previous store’s', async () => {
    const { calls, fetcher } = createFetcher();
    const [store, setStore] = createSignal('store-1');
    const res = createStoreScopedResource<Row>(store, fetcher);
    const dispose = createRoot(d => {
      createComputed(() => res.noSuspense());
      return d;
    });
    calls[0].resolve(rows());
    await settle();

    setStore('store-2');
    calls[1].resolve(undefined);
    await settle();

    expect(res.noSuspense()).toEqual([]);
    expect(res.loading()).toBe(false);

    dispose();
  });
});
