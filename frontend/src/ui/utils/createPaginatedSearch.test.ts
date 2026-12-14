import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot } from 'solid-js';
import { countWrite } from '@/writeCount';
import { createPaginatedSearch, type Page } from './createPaginatedSearch';
import { SEARCH_DEBOUNCE_MS, SEARCH_REUSE_MS } from './serverSearch';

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
// A picker whose fetch reads nothing but the search text.
const reuseKey = () => '';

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
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha'));

      // Two searches; both fetches in flight, the first now stale.
      search.setSearch('ab');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      search.setSearch('abc');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(3);

      // The stale 'ab' response lands late: dropped by the request-id guard —
      // items untouched, and its text must NOT read as settled.
      await respond(calls[1], page('abacavir'));
      expect(search.items()).toEqual(['alpha']);
      expect(search.pending()).toBe(true);

      // The latest 'abc' response applies and settles.
      await respond(calls[2], page('abacavir'));
      expect(search.items()).toEqual(['abacavir']);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  it('a failed page-0 fetch (undefined) still settles: empty items, not pending', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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

      // The next open answers the empty search again — from the answer it
      // already had (#3359), so no request is made to reopen.
      search.ensure();
      expect(calls).toHaveLength(2);
      expect(search.items()).toEqual(['alpha', 'beta']);
      expect(search.pending()).toBe(false);
      dispose();
    });
  });

  it('reset() cancels the debounced fetch and discards one in flight', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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
        reuseKey,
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
// a 500 ms wait, no server search for one letter, a first page reused for text
// already searched, and an overtaken fetch aborted so it stops downloading.
describe('createPaginatedSearch round trips', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('waits 500 ms after the last keystroke before searching', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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

  it('does not search for one letter: the blank answer stands, narrowed by the selector', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha', 'beta'));

      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(1);
      expect(search.tooShort()).toBe(true);
      // The blank search's answer is in, so nothing is on its way.
      expect(search.pending()).toBe(false);
      expect(search.items()).toEqual(['alpha', 'beta']);

      // Spaces don't count towards the two.
      search.setSearch(' a ');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(1);

      search.setSearch('al');
      expect(search.tooShort()).toBe(false);
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(2);
      expect(calls[1].search).toBe('al');
      dispose();
    });
  });

  it('a second letter deleted before the wait is over asks for nothing', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha'));

      search.setSearch('a');
      search.setSearch('al');
      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(1);
      dispose();
    });
  });

  it('asks for the blank list again on one letter once a save has been made, or a minute has passed', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha'));

      // A save sent and settled since the blank list was asked for.
      countWrite();
      countWrite();
      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(2);
      expect(calls[1].search).toBe('');
      await respond(calls[1], page('alpha', 'amikacin'));
      expect(search.items()).toEqual(['alpha', 'amikacin']);

      // A minute on, one letter asks again too.
      search.setSearch('al');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[2], page('alpha'));
      vi.advanceTimersByTime(SEARCH_REUSE_MS);
      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(4);
      expect(calls[3].search).toBe('');
      dispose();
    });
  });

  it('Enter searches one letter at once, until the text changes', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha', 'beta'));

      search.setSearch('a');
      search.submit('a');
      expect(calls).toHaveLength(2);
      expect(calls[1].search).toBe('a');
      expect(search.tooShort()).toBe(false);
      expect(search.pending()).toBe(true);
      await respond(calls[1], page('alpha'));
      expect(search.pending()).toBe(false);
      expect(search.items()).toEqual(['alpha']);

      // The text changes to another letter: a pause on one letter again,
      // answered by the blank list (remembered from the start).
      search.setSearch('ab');
      search.setSearch('b');
      expect(search.tooShort()).toBe(true);
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(2);
      expect(search.items()).toEqual(['alpha', 'beta']);
      dispose();
    });
  });

  it('asks again for text whose search failed', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha'));
      search.setSearch('para');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], undefined);

      // A letter typed and deleted within the wait: 'para' again.
      search.setSearch('parax');
      search.setSearch('para');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(3);
      expect(calls[2].search).toBe('para');
      dispose();
    });
  });

  it('on one letter, the next page is the blank list’s, not a one-letter search', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], { nodes: ['alpha', 'beta'], totalCount: 4 });

      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      search.loadMore();
      expect(calls).toHaveLength(2);
      expect(calls[1]).toMatchObject({ search: '', offset: 2 });
      await respond(calls[1], { nodes: ['gamma', 'delta'], totalCount: 4 });
      expect(search.items()).toEqual(['alpha', 'beta', 'gamma', 'delta']);
      dispose();
    });
  });

  it('during the wait after a keystroke, the next page is of the text the rows answer', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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

  it('going back to text already searched reuses its answer without asking again', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha', 'amoxicillin'));

      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], page('amikacin', 'amoxicillin'));
      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[2], page('amoxicillin'));

      // A backspace: 'am' was answered a moment ago.
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(3);
      expect(search.items()).toEqual(['amikacin', 'amoxicillin']);
      expect(search.pending()).toBe(false);

      // Back to one letter: answered by the blank search, held from the start.
      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(3);
      expect(search.items()).toEqual(['alpha', 'amoxicillin']);
      dispose();
    });
  });

  it('asks again once a remembered answer is a minute old', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha'));
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], page('amikacin'));
      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[2], page('amoxicillin'));

      vi.advanceTimersByTime(SEARCH_REUSE_MS);
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(4);
      expect(calls[3].search).toBe('am');
      dispose();
    });
  });

  it('forgets remembered answers after a save', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha'));
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], page('amikacin'));
      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[2], page('amoxicillin'));

      // A save sent and settled (graphqlFetch counts both).
      countWrite();
      countWrite();
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(4);
      dispose();
    });
  });

  it('does not remember an answer that a save overlapped', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
      await respond(calls[0], page('alpha'));
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      // The save is sent while 'am' is on its way.
      countWrite();
      await respond(calls[1], page('amikacin'));
      countWrite();
      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[2], page('amoxicillin'));

      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(4);
      dispose();
    });
  });

  it('reuses an answer only for the same reuse key', async () => {
    const { calls, fetchPage } = createFetcher();
    let category = 'fridges';
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({
        fetchPage,
        reuseKey: () => category,
      });
      await respond(calls[0], page('alpha'));
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], page('amikacin'));
      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[2], page('amoxicillin'));

      // What the fetch reads besides the text has changed.
      category = 'freezers';
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(4);
      dispose();
    });
  });

  it('reuses nothing for a picker that gives no reuse key', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      await respond(calls[0], page('alpha'));
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], page('amikacin'));
      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[2], page('amoxicillin'));

      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(4);
      dispose();
    });
  });

  // Without a key, what the fetch leaves out can change unseen (an item just
  // added to a plugin's list), so a landed blank answer isn't trusted again.
  it('without a reuse key, one letter asks for the blank list again once its answer has landed', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage });
      // Still on its way: the letter waits for that answer, asking nothing.
      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(1);
      await respond(calls[0], page('alpha'));

      search.setSearch('');
      search.setSearch('b');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(2);
      expect(calls[1].search).toBe('');
      dispose();
    });
  });

  it('with remember off, the key still stops a repeat of the request just made, but an older answer is asked for again', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({
        fetchPage,
        reuseKey,
        remember: () => false,
      });
      await respond(calls[0], page('alpha'));
      search.setSearch('a');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(1);

      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[1], page('amikacin'));
      search.setSearch('amo');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      await respond(calls[2], page('amoxicillin'));
      search.setSearch('am');
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      expect(calls).toHaveLength(4);
      dispose();
    });
  });

  it('aborts a fetch once a newer search replaces it', async () => {
    const { calls, fetchPage } = createFetcher();
    await createRoot(async dispose => {
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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
      const search = createPaginatedSearch<string>({ fetchPage, reuseKey });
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
