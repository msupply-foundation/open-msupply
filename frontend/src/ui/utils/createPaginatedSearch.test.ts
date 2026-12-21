import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot } from 'solid-js';
import { createPaginatedSearch, type Page } from './createPaginatedSearch';
import { SEARCH_DEBOUNCE_MS } from './serverSearch';

// The pending contract (#318): `pending()` is true whenever `items()` doesn't
// answer the CURRENT search text — through the debounce window, while the
// page-0 fetch is in flight, and across a discarded stale response — and flips
// false only when a page-0 response for that text is applied. Consumers
// (AsyncCombobox) rely on it to client-filter the held rows so a fast
// type-and-Enter can't commit an option from the previous query.
//
// Fake timers drive the debounce; each fetch resolves via a manually-controlled
// deferred so responses can land out of order (the stale-response race).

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

const page = (...names: string[]): Page<string> => ({
  nodes: names,
  totalCount: names.length,
});

// A fetchPage stub that parks every call as a deferred, keyed by arrival
// order, so tests choose when (and in what order) responses land.
const createFetcher = () => {
  const calls: {
    search: string;
    offset: number;
    signal: AbortSignal;
    d: Deferred<Page<string> | undefined>;
  }[] = [];
  const fetchPage = (search: string, offset: number, signal: AbortSignal) => {
    const d = deferred<Page<string> | undefined>();
    calls.push({ search, offset, signal, d });
    return d.promise;
  };
  return { calls, fetchPage };
};

// Resolve a parked call and wait for fetchAt's continuation (registered before
// this await, so it has completed by the time the await resumes).
const respond = async (
  call: { d: Deferred<Page<string> | undefined> },
  value: Page<string> | undefined
) => {
  call.d.resolve(value);
  await call.d.promise;
};

describe('createPaginatedSearch pending semantics', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is pending until the eager first page applies', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      // The eager page-0 fetch is in flight — nothing answered yet.
      expect(search.pending()).toBe(true);
      expect(search.loading()).toBe(true);
      await respond(calls[0], page('alpha', 'beta'));
      expect(search.items()).toEqual(['alpha', 'beta']);
      expect(search.pending()).toBe(false);
      expect(search.loading()).toBe(false);
      dispose();
    });
  });

  it('goes pending on setSearch through the debounce window and the in-flight fetch, and settles when the response applies', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));
      expect(search.pending()).toBe(false);

      // Keystroke: pending immediately, though the debounced fetch hasn't
      // fired yet (loading stays false — nothing is in flight).
      search.setSearch('amo');
      expect(search.pending()).toBe(true);
      expect(search.loading()).toBe(false);
      expect(calls).toHaveLength(1);

      // Debounce settles → the fetch fires; still pending, now loading.
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(2);
      expect(calls[1].search).toBe('amo');
      expect(search.pending()).toBe(true);
      expect(search.loading()).toBe(true);
      // The held items are still the previous query's until the response.
      expect(search.items()).toEqual(['alpha']);

      await respond(calls[1], page('amoxicillin'));
      expect(search.items()).toEqual(['amoxicillin']);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  it('a discarded stale response neither settles pending nor clobbers items', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));

      // Two searches; both fetches in flight, the first now stale.
      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      search.setSearch('ab');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(3);

      // The stale 'a' response lands late: dropped by the request-id guard —
      // items untouched, and its text must NOT read as settled.
      await respond(calls[1], page('apple'));
      expect(search.items()).toEqual(['alpha']);
      expect(search.pending()).toBe(true);

      // The latest 'ab' response applies and settles.
      await respond(calls[2], page('abacavir'));
      expect(search.items()).toEqual(['abacavir']);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  it('a failed page-0 fetch (undefined) still settles: empty items, not pending', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));

      search.setSearch('zz');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      // The server answered (with a failure the fetcher already surfaced) —
      // holding pending would suppress "no matches" forever.
      await respond(calls[1], undefined);
      expect(search.items()).toEqual([]);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  it('loadMore (a next page for the settled search) never flips pending', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], { nodes: ['alpha'], totalCount: 3 });
      expect(search.hasMore()).toBe(true);

      search.loadMore();
      expect(calls).toHaveLength(2);
      expect(calls[1].offset).toBe(1);
      // Appending to the settled list: the held items still answer the
      // current text, so consumers must not blank or re-filter them.
      expect(search.pending()).toBe(false);
      expect(search.loadingMore()).toBe(true);

      await respond(calls[1], { nodes: ['beta'], totalCount: 3 });
      expect(search.items()).toEqual(['alpha', 'beta']);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  // reset() is the abandon half of the contract (#985): a selector whose popup
  // closes must not go on holding one spent query's rows as though they were
  // the list. It drops the text, the rows, and anything still owed for them,
  // and re-arms the deferred first fetch — without issuing a request itself.
  it('reset() drops the search text and its rows, and re-arms the first fetch', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha', 'beta'));

      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], page('amoxicillin'));
      expect(search.items()).toEqual(['amoxicillin']);

      // Abandoned: no request made, nothing held that answers 'amo'.
      search.reset();
      expect(calls).toHaveLength(2);
      expect(search.items()).toEqual([]);
      expect(search.pending()).toBe(true);

      // The next open fetches page 0 for the empty search again.
      search.ensure();
      expect(calls).toHaveLength(3);
      expect(calls[2].search).toBe('');
      expect(calls[2].offset).toBe(0);
      await respond(calls[2], page('alpha', 'beta'));
      expect(search.items()).toEqual(['alpha', 'beta']);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  it('reset() cancels the debounced fetch and discards one in flight', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));

      // One fetch in flight, another still waiting out the debounce.
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(2);
      search.setSearch('amo');

      search.reset();
      // The debounced 'amo' never fires...
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(2);
      // ...and the in-flight 'am' response is dropped rather than applied.
      await respond(calls[1], page('amikacin'));
      expect(search.items()).toEqual([]);
      dispose();
    });
  });

  it('reset() is a no-op on an empty search, so reopening an untouched selector refetches nothing', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha', 'beta'));

      search.reset();
      search.ensure();
      expect(calls).toHaveLength(1);
      expect(search.items()).toEqual(['alpha', 'beta']);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  it('deferred (eager: false): pending until ensure() fires and its page applies', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({
        fetchPage,
        eager: false,
      });
      // Nothing fetched, nothing answered — items don't answer '' yet.
      expect(calls).toHaveLength(0);
      expect(search.pending()).toBe(true);
      expect(search.loading()).toBe(false);

      search.ensure();
      expect(calls).toHaveLength(1);
      await respond(calls[0], page('alpha'));
      expect(search.pending()).toBe(false);
      dispose();
    });
  });
});

// Fewer round trips (spec/ui-standards/inputs.md › Server-bound input, #3359):
// a 500 ms wait, and an overtaken fetch aborted so it stops downloading.
describe('createPaginatedSearch round trips', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('waits 500 ms after the last keystroke before searching', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));

      search.setSearch('am');
      vi.advanceTimersByTime(400);
      search.setSearch('amo');
      vi.advanceTimersByTime(499);
      expect(calls).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(calls).toHaveLength(2);
      expect(calls[1].search).toBe('amo');
      dispose();
    });
  });

  it('searches one letter like longer text', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));
      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls[1]).toMatchObject({ search: 'a', offset: 0 });
      dispose();
    });
  });

  it('Enter searches at once, without the wait', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));
      search.setSearch('am');
      search.submit('am');
      expect(calls).toHaveLength(2);
      expect(calls[1]).toMatchObject({ search: 'am', offset: 0 });
      // The keystroke's own search was dropped, not sent again after the wait.
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(2);
      await respond(calls[1], page('amikacin'));
      expect(search.items()).toEqual(['amikacin']);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  it('during the wait after a keystroke, the next page is of the text the rows answer', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], { nodes: ['amikacin'], totalCount: 2 });

      // 'amo' typed; its search waits on the pause. The rows answer 'am'.
      search.setSearch('amo');
      search.loadMore();
      expect(calls[2]).toMatchObject({ search: 'am', offset: 1 });
      dispose();
    });
  });

  it('aborts a fetch once a newer search replaces it', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));
      expect(calls[0].signal.aborted).toBe(false);

      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      search.setSearch('amo');
      // Still waiting out the debounce: 'am' carries on.
      expect(calls[1].signal.aborted).toBe(false);
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls[1].signal.aborted).toBe(true);
      expect(calls[2].signal.aborted).toBe(false);
      dispose();
    });
  });

  it('aborts the fetch on its way when the search is reset or goes away', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      search.reset();
      expect(calls[1].signal.aborted).toBe(true);

      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      dispose();
      expect(calls[2].signal.aborted).toBe(true);
    });
  });
});
