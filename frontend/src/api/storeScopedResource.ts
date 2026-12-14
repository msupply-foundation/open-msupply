import { createMemo, createResource, createRoot } from 'solid-js';
import { sameFetchedValue } from '../typeHelpers';
import { gated } from './gated';

// A store-scoped, lazy, de-duplicated global cache — the reusable shape for
// app-wide lookups that depend on the current store (master lists, locations,
// …). Generalises the storeContext pattern (kdd/state-management:
// resource-signal global state).
//
// Built on `createResource` inside a lazy `createRoot` singleton, which gives
// us the three behaviours for free:
//   - Lazy: the resource (and its reactive owner) is created on FIRST use — a
//     screen that never reads the cache never creates or fetches it.
//   - Store-aware: the resource's source is `storeId`, so it refetches whenever
//     the current store changes. The key is the store id — no hand-rolled
//     comparison.
//   - De-duplicated: one shared instance (the singleton) + createResource's own
//     single-flight means N consumers (e.g. 30 table cells reading the same
//     cache) cause ONE request, not N. No debounce needed — dedup is exact and
//     immediate.
//
// `createRoot` gives the resource an owner so it disposes cleanly (and avoids
// Solid's "computation created outside a root" warning).
//
// Suspense safety (kdd/state-management: no remounts on interaction): the
// consumer chooses its read behaviour by NAME — `suspends()` vs `noSuspense()`
// — rather than there being one `data()` whose suspend behaviour you have to
// remember. The factory never exposes the raw resource, so those two named
// accessors are the only reads.
//
// Failures: the fetcher returns undefined, and what follows depends on the
// load. A failed refetch of the current store's list keeps the list already
// held; a failed first load, or one after a store switch, falls back to an
// empty list, so consumers show their empty state. A load started by
// `invalidate` (the post-sync refresh) is a background one, so graphqlFetch
// opens no global modal for it; any other failure trips the global
// unexpected-error (or permission-denied) modal.

export type StoreScopedResource<T> = {
  /**
   * The list for the current store, read through the raw resource — so this
   * SUSPENDS an ancestor <Suspense> while the first load is pending (and
   * re-suspends if you read it during a refetch that has no prior value).
   * Reading it arms the lazy fetch. Use this only where a <Suspense> fallback
   * is exactly the UX you want; otherwise `noSuspense`.
   */
  suspends: () => T[];
  /**
   * The list for the current store, read WITHOUT ever suspending: `[]` until
   * the first load resolves, then the loaded list, and it keeps the previous
   * list during a refetch (no flash). This is the no-remount read
   * (kdd/state-management). NB: this is NOT `resource.latest` — `.latest` still
   * suspends on the first pending read; this gates on `resource.state` so it
   * never trips the boundary. Reading it arms the fetch.
   *
   * Also the resource-path equal-data boundary (kdd/state-management decision
   * 5): a refetch that returns equal data notifies no consumer, and they keep
   * the ORIGINAL array reference — even when the fetcher rebuilds its value
   * every load (a sort, a parse) and despite `resource.state` churning on
   * every load.
   */
  noSuspense: () => T[];
  /**
   * True while there is no list for the current store to show: the first load,
   * and after a store switch until the new store's list arrives. A refetch of
   * the current store's list (after a sync or a save) leaves it false: the held
   * list stays on screen and updates in place, so a picker or form gated on
   * `loading` never blanks or remounts for it (OMS-REG-SYNC-03.32).
   */
  loading: () => boolean;
  /** Force a refetch now (e.g. after a mutation that changed the list).
   * Awaitable. NB: arms the lazy cache — refetching a never-read cache builds
   * it and fetches. From a screen that only WRITES the list (and may never
   * read it), use `invalidate` instead. */
  refetch: () => Promise<void>;
  /** Mark the cache stale after a mutation changed the list: refetches an
   * ARMED cache, and leaves a never-read one unbuilt — it simply loads fresh
   * on its first real read, so invalidating never costs an unwanted fetch.
   * Fire-and-forget, and a background load: the fetcher is told
   * `background: true`, so a failure opens no global modal over whatever
   * screen is open, and the list already held stays on screen. */
  invalidate: () => void;
};

export function createStoreScopedResource<T>(
  // The current store id (module-level reactive accessor, e.g. currentStoreId).
  storeId: () => string | undefined,
  // Fetches the list for a store; returns undefined on failure. Pass
  // `background` on to graphqlFetch: it is true for an `invalidate` (the
  // post-sync refresh), whose failure must not open a global modal over
  // whatever screen is open; any other load reports its failure globally.
  // May freely DERIVE from the response (sort, parse, wrap) — the noSuspense
  // memo below restores the identity such a derivation loses, so a background
  // refetch returning equal data still publishes nothing.
  fetcher: (
    storeId: string,
    options: { background: boolean }
  ) => Promise<T[] | undefined>
): StoreScopedResource<T> {
  // Lazy singleton: one instance built on first use, shared by every consumer.
  let instance: StoreScopedResource<T> | undefined;

  const build = (): StoreScopedResource<T> =>
    createRoot(() => {
      // Each load records the store it was fetched for, so `loading` can tell
      // a refetch of the current store's list from a store switch. A failed
      // refetch of the same store keeps the list already held: replacing it
      // with [] would empty every picker on screen until the next successful
      // load. A failed first load, or one after a store switch, has no list
      // for this store to keep and falls back to [].
      const [resource, { refetch }] = createResource<
        { storeId: string; rows: T[] },
        string,
        'background'
      >(storeId, async (id, info) => {
        const rows = await fetcher(id, {
          background: info.refetching === 'background',
        });
        if (rows === undefined && info.value?.storeId === id) return info.value;
        return { storeId: id, rows: rows ?? [] };
      });
      // No-suspend read: the shared `gated` gate (NOT `.latest`, which still
      // suspends on the first pending read — the exact remount bug, see the
      // type doc / kdd/state-management). 'refreshing' keeps the prior value
      // during a refetch; any other state falls back to []. Never trips the
      // boundary, first read or later.
      //
      // An OWNED MEMO, not a plain accessor, and that is load-bearing
      // (kdd/state-management decision 5; pitfalls §16): Solid flips
      // `resource.state` on EVERY load (ready → refreshing → ready), value
      // change or not, so a plain accessor would wake every consumer twice per
      // refetch — under the post-sync refresh, on every completed run. The memo
      // re-runs on that churn but its unchanged output stops the propagation
      // here. `equals: sameFetchedValue` extends the boundary to fetchers that
      // REBUILD their value every load (vvmStatus's sort, tableConfig's parse —
      // and the fresh `[]` a failed fetch yields): structurally equal data
      // keeps the ORIGINAL array, so consumers can never observe an unchanged
      // refresh. The stringify only runs when the reference actually changed
      // (`===` is its fast path).
      //
      // The read itself goes through `gated` — the one canonical spelling of
      // the read-safety gate (api/gated.ts), so this stays in step with the
      // 20-odd call sites that use it rather than restating the state check.
      const noSuspense = createMemo(
        () => gated(resource)?.rows ?? [],
        undefined,
        {
          equals: sameFetchedValue,
        }
      );
      // "Nothing to show for the current store yet", not "a fetch is in
      // flight": a refetch of the same store's list must not read as loading,
      // or every picker and form gated on it blanks on each completed sync run
      // (OMS-REG-SYNC-03.32). An owned memo for the same reason as noSuspense:
      // the state churn of every load stops here.
      const loading = createMemo(() => {
        const id = storeId();
        return id != null && gated(resource)?.storeId !== id;
      });
      return {
        // Idiomatic resource read — suspends an ancestor <Suspense> on the
        // first pending read. `?? []` only matters once resolved; while
        // pending, reading `resource()` suspends before this runs.
        suspends: () => resource()?.rows ?? [],
        noSuspense,
        loading,
        refetch: async () => {
          await refetch();
        },
        invalidate: () => {
          void refetch('background');
        },
      };
    });

  return {
    suspends: () => (instance ??= build()).suspends(),
    noSuspense: () => (instance ??= build()).noSuspense(),
    loading: () => (instance ??= build()).loading(),
    refetch: () => (instance ??= build()).refetch(),
    // Deliberately NOT `??=`: invalidating an unbuilt cache must stay a no-op,
    // or every write-only screen would arm (and fetch) a list nobody reads.
    invalidate: () => instance?.invalidate(),
  };
}
