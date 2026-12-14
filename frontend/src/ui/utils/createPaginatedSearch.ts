import { batch, createSignal, onCleanup } from 'solid-js';
import { writesSoFar } from '../../writeCount';
import { createDebounced } from './createDebounced';
import {
  createAnswerMemory,
  SEARCH_DEBOUNCE_MS,
  stillCurrent,
  tooShortToSearch,
} from './serverSearch';

/**
 * Infinite scroll: fetch the next page once the scroll box is within this many
 * px of its bottom — a small lead so the page is on its way before the user
 * reaches the very end. Shared by every surface that pages on scroll (the
 * combobox listbox, a paged sub-table), so they all feel the same.
 */
export const NEXT_PAGE_THRESHOLD_PX = 100;

/**
 * Whether a scroll box is near enough to its bottom to ask for the next page.
 */
export const isNearScrollEnd = (el: HTMLElement): boolean =>
  el.scrollHeight - el.scrollTop - el.clientHeight < NEXT_PAGE_THRESHOLD_PX;

// One page of results from the server: the rows plus the grand total (so we
// know when there are no more pages to fetch).
export interface Page<T> {
  nodes: T[];
  totalCount: number;
}

export interface PaginatedSearchOptions<T> {
  /**
   * Fetch one page. Called with the current search text and the offset into the
   * full (server-filtered) result set (the offset is the number of rows already
   * accumulated). The fetcher owns its own page size. Returns the page, or
   * `undefined` on a failed fetch (graphqlFetch already surfaced the error) —
   * treated as "no rows, stop paging" so the list doesn't spin forever.
   *
   * Pass `signal` on to graphqlFetch: it is aborted once a newer search (or
   * page) replaces this one, so the abandoned answer stops using a slow
   * connection. The server still finishes the work; aborting only spares the
   * download. An aborted fetch resolves to undefined like any other failure.
   */
  fetchPage: (
    search: string,
    offset: number,
    signal: AbortSignal
  ) => Promise<Page<T> | undefined>;
  /**
   * Everything besides the search text that `fetchPage` reads at fetch time,
   * as a string: the store, ids it leaves out, a chosen category. A first page
   * is reused only for the same text AND the same key, so an answer is never
   * reused after something it depends on has changed (e.g. a store added to a
   * draft that the picker then leaves out). '' when the fetch reads nothing
   * else. Omitted, no answer is reused, and a request is skipped as a repeat
   * only while the same one is still on its way: a picker can't be trusted to
   * depend on the text alone unless it says so (plugins written before this).
   */
  reuseKey?: () => string;
  /**
   * Whether answers are remembered and shown again for about a minute (the
   * default, with a `reuseKey`). False for rows carrying something that can
   * change without a save (ItemSearch's "already on the document" badges):
   * the key still stops a request repeating the one just made, but an older
   * answer is never shown again. Read at each fetch.
   */
  remember?: () => boolean;
  /** Debounce for the search input, in ms. Defaults to SEARCH_DEBOUNCE_MS. */
  debounceMs?: number;
  /**
   * Fetch the first (empty-search) page immediately on creation — the default,
   * right for pickers that mount when they're about to be used (a modal's item
   * search). Pass `false` to defer that fetch to the first `ensure()` call —
   * for pickers that mount with the page (a detail toolbar's customer lookup),
   * so one the user never opens never fetches.
   */
  eager?: boolean;
}

export interface PaginatedSearch<T> {
  /** The accumulated rows across all pages fetched for the current search. */
  items: () => T[];
  /** A first-page fetch is in flight (the whole list is (re)loading). */
  loading: () => boolean;
  /**
   * The typed search text is ahead of `items()`: the last page-0 response the
   * server answered was for a DIFFERENT text (debounce window / request in
   * flight), or no page-0 response has been applied yet. While true, `items()`
   * still holds the previous query's rows — a selector must not present them
   * as answers to the current text (client-filter them, or blank the list) and
   * must not conclude "no matches", because the pending fetch can still change
   * both. Flips false only when a page-0 response for the current text is
   * applied (stale responses are discarded and don't settle it).
   *
   * Text too short to search for (see `tooShort`) is answered by the blank
   * search, so it isn't pending once that answer is in.
   */
  pending: () => boolean;
  /**
   * The typed text is too short to search for on the server (one letter, see
   * SEARCH_MIN_CHARS), so `items()` answers the blank search instead. A
   * selector narrows those rows in the browser, and when none match says to
   * type more rather than "no matches": the server was never asked.
   */
  tooShort: () => boolean;
  /**
   * A subsequent page is in flight (append a spinner row, don't blank the
   * list).
   */
  loadingMore: () => boolean;
  /** More pages exist for the current search (accumulated < totalCount). */
  hasMore: () => boolean;
  /**
   * Set the search text — debounced; resets to page 0 once it settles. Text
   * too short to search for searches for blank instead, and text whose search
   * is already answered or on its way issues nothing.
   */
  setSearch: (value: string) => void;
  /**
   * Enter in a box searching a list: search for the text now, without the
   * wait, one letter included — a deliberate choice, not a pause.
   */
  submit: (value: string) => void;
  /**
   * Abandon the current search: forget the typed text AND the pages fetched for
   * it, dropping anything in flight or waiting on the debounce, and re-arm the
   * deferred first fetch so the next `ensure()` fetches page 0 for the empty
   * search. Issues no request itself — closing a popup makes no network call.
   *
   * The counterpart to `ensure()`, and what keeps a reopened selector honest:
   * without it `items()` goes on answering a query the user can no longer see
   * (#985 — a picker reopened after a search offered only its own last result).
   * No-op when the text is already empty, so reopening a selector nobody typed
   * into is instant.
   */
  reset: () => void;
  /** Fetch the next page (call when the list scrolls near the bottom). No-op
   * while a fetch is in flight or when there are no more pages. */
  loadMore: () => void;
  /** Arm the deferred (`eager: false`) first fetch — call on first open/focus.
   * No-op once any fetch has run, so firing per open is safe. */
  ensure: () => void;
}

/**
 * Drives a server-side-filtered, offset-paginated search that accumulates pages
 * for infinite scroll. The reusable half of a server-fed selector: it owns the
 * fetch/accumulate/paging state; the component (AsyncCombobox) owns the input +
 * listbox + scroll sentinel and just calls setSearch/loadMore/ensure and reads
 * items/loading.
 *
 * Entity-agnostic — fetchPage is the only coupling. Lives in the shared UI
 * layer (alongside AsyncCombobox) so a ui/ component can build on it without
 * importing from src/domain.
 *
 * Concurrency: each fetch is tagged with a monotonically increasing request id;
 * a resolved page is applied only if it's still the latest request, so a slow
 * page-0 response for an old search can't clobber a newer search's results
 * (the classic autocomplete race). The replaced fetch is also aborted, so its
 * answer stops downloading. Reads happen under a reactive owner (a component),
 * so the debounce timer auto-cancels on cleanup.
 *
 * Fewer round trips (spec/ui-standards/inputs.md › Server-bound input, #3359):
 * one letter isn't searched for (`tooShort`), and the first page for text
 * already searched is reused (createAnswerMemory) — after a backspace, or when
 * the picker reopens. Narrowing an earlier answer in the browser is only ever
 * an interim view (AsyncCombobox), never the answer.
 */
export const createPaginatedSearch = <T>(
  options: PaginatedSearchOptions<T>
): PaginatedSearch<T> => {
  const [search, setSearchSignal] = createSignal('');
  const [items, setItems] = createSignal<T[]>([]);
  const [totalCount, setTotalCount] = createSignal(0);
  const [loading, setLoading] = createSignal(false);
  const [loadingMore, setLoadingMore] = createSignal(false);
  // The search text whose page-0 response was last APPLIED — i.e. what
  // `items()` actually answers. Starts undefined (nothing answered yet), and
  // only advances when a page-0 response survives the request-id guard below,
  // so a discarded stale response can never mark its text as settled. A failed
  // fetch (undefined page) still settles: the server did answer (with nothing),
  // and holding pending forever would suppress "no matches" indefinitely.
  const [settled, setSettled] = createSignal<string | undefined>(undefined);

  // The latest request wins: bump on every fetch, drop any response whose tag
  // is stale by the time it resolves.
  let requestId = 0;
  // Guard loadMore against firing while a fetch is already running.
  let fetching = false;
  // Whether any fetch has run — gates `ensure()` (the deferred first fetch) so
  // it can't duplicate a page 0 that typing already triggered.
  let armed = false;

  // What the latest page-0 fetch asked for (its reuse key and text), answered
  // or on its way. Undefined once a reset abandons it. Asking for it again
  // issues nothing.
  let requested: string | undefined;
  // When that was asked for, and writesSoFar() then: a request for it again is
  // skipped only while the answer is as current as a remembered one would be.
  let requestedAt = 0;
  let requestedWrites = 0;
  const askFor = (value: string) =>
    `${options.reuseKey?.() ?? ''}\u0000${value}`;
  // Without a key a changed exclusion can't be seen, so only a request still
  // on its way counts: its answer is the one about to land anyway.
  const alreadyAsked = (value: string) =>
    askFor(value) === requested &&
    (options.reuseKey
      ? stillCurrent(requestedAt, requestedWrites)
      : inFlight !== undefined);
  const remembers = () =>
    options.reuseKey !== undefined && (options.remember?.() ?? true);
  // The fetch on its way, aborted when a newer one replaces it.
  let inFlight: AbortController | undefined;
  const abortInFlight = () => {
    inFlight?.abort();
    inFlight = undefined;
  };

  // First pages already answered, by what they answer (askFor).
  const remembered = createAnswerMemory<Page<T>>();

  // What the server is asked for: text too short to search for asks for
  // everything, which the selector narrows in the browser.
  // One letter asked for with Enter (`submit`) is searched for like longer
  // text, until the text changes.
  const [chosen, setChosen] = createSignal<string>();
  const serverText = (value: string) =>
    tooShortToSearch(value) && value !== chosen() ? '' : value;

  const hasMore = () => items().length < totalCount();
  const tooShort = () => serverText(search()) !== search();

  // `items()` doesn't answer the CURRENT text yet: the debounce window between
  // a keystroke and its fetch counts too (search advances immediately in
  // setSearch, the fetch only fires when the debounce settles), which is why
  // this compares texts rather than just mirroring `loading`.
  const pending = () => loading() || serverText(search()) !== settled();

  // Fetch a page. offset 0 = a fresh search (replace + show the full-list
  // spinner); offset > 0 = append the next page (show the more spinner).
  const fetchAt = async (value: string, offset: number) => {
    const id = ++requestId;
    abortInFlight();
    armed = true;
    const asked = askFor(value);
    if (offset === 0) {
      requested = asked;
      requestedWrites = writesSoFar();
      const known = remembers() ? remembered.recall(asked) : undefined;
      requestedAt = known
        ? (remembered.answeredAt(asked) ?? Date.now())
        : Date.now();
      if (known) {
        fetching = false;
        batch(() => {
          setItems(known.nodes);
          setTotalCount(known.totalCount);
          setSettled(value);
          setLoading(false);
          setLoadingMore(false);
        });
        return;
      }
    }
    fetching = true;
    if (offset === 0) setLoading(true);
    else setLoadingMore(true);

    const controller = new AbortController();
    inFlight = controller;
    const writes = writesSoFar();
    const page = await options.fetchPage(value, offset, controller.signal);
    if (inFlight === controller) inFlight = undefined;

    // A newer search/loadMore started while we awaited — discard this response.
    if (id !== requestId) return;

    // Kept only if no save was sent or settled while it was on its way.
    if (offset === 0 && page && remembers())
      remembered.keep(asked, page, writes);
    // A failed search (no page) answers nothing: the same text asks again.
    if (offset === 0 && !page) requested = undefined;

    batch(() => {
      if (offset === 0) {
        setItems(page?.nodes ?? []);
        // This response is now what `items()` answers. Behind the id guard, so
        // only the latest request can settle its text (see `settled`).
        setSettled(value);
      } else if (page) {
        setItems(prev => [...prev, ...page.nodes]);
      }
      if (page) setTotalCount(page.totalCount);
      setLoading(false);
      setLoadingMore(false);
    });
    fetching = false;
  };

  // Search text settles → reset to page 0. Debounced so we fire one request per
  // burst of keystrokes with the latest text (createDebounced buffers args).
  const runSearch = createDebounced((value: string) => {
    if (alreadyAsked(value)) return;
    void fetchAt(value, 0);
  }, options.debounceMs ?? SEARCH_DEBOUNCE_MS);

  const setSearch = (value: string) => {
    if (value !== chosen()) setChosen(undefined);
    setSearchSignal(value);
    const ask = serverText(value);
    // Already answered or on its way (e.g. a second letter deleted, back to
    // one, which searches for blank like the first letter did): drop any
    // search still waiting on the debounce and ask for nothing. Not once the
    // answer is a minute old or a save has been made since it was asked for:
    // then it is asked for again, like a remembered answer would be.
    if (alreadyAsked(ask)) return runSearch.cancel();
    runSearch(ask);
  };

  const submit = (value: string) => {
    batch(() => {
      setChosen(value);
      setSearchSignal(value);
    });
    runSearch.cancel();
    if (!alreadyAsked(value)) void fetchAt(value, 0);
  };

  // Abandon the search (see `reset` in the interface). Everything the old text
  // produced goes: the debounced call that hasn't fired, any response still in
  // flight (bumping the request id makes the guard in fetchAt drop it), and the
  // rows themselves — they answer a query that no longer exists, and leaving
  // them behind is precisely how a reopened picker ends up presenting one
  // stale search as the whole list. `settled` goes back to undefined, so
  // `pending()` correctly says nothing answers the empty search yet.
  const reset = () => {
    // Nothing to abandon: the held rows — or the fetch on its way — already
    // answer the empty search.
    if (search() === '') return;
    setChosen(undefined);
    requestId++;
    abortInFlight();
    runSearch.cancel();
    requested = undefined;
    fetching = false;
    armed = false;
    batch(() => {
      setSearchSignal('');
      setItems([]);
      setTotalCount(0);
      setSettled(undefined);
      setLoading(false);
      setLoadingMore(false);
    });
  };

  // The next page of what the rows answer (`settled`), not of the text in the
  // box: one letter is answered by the blank search, and text typed during the
  // wait hasn't been asked for yet. Paging the box's text would add another
  // search's rows after these.
  const loadMore = () => {
    const answered = settled();
    if (fetching || !hasMore() || answered === undefined) return;
    void fetchAt(answered, items().length);
  };

  // Eager (default): kick off the initial (empty-search) page so the list has
  // content the moment it opens, before the user types. Deferred: the first
  // page waits for `ensure()` (first open/focus).
  if (options.eager ?? true) void fetchAt('', 0);

  const ensure = () => {
    if (!armed) void fetchAt('', 0);
  };

  // Drop any in-flight response on teardown by advancing the id past what any
  // pending fetch captured (the debounce timer is auto-cancelled by
  // createDebounced under the owner).
  onCleanup(() => {
    requestId++;
    abortInFlight();
  });

  return {
    items,
    loading,
    pending,
    tooShort,
    loadingMore,
    hasMore,
    setSearch,
    submit,
    reset,
    loadMore,
    ensure,
  };
};
