import { createMemo, createSignal, type JSX } from 'solid-js';
import { Combobox } from './Combobox';
import { t } from '../../../intl';
import {
  createPaginatedSearch,
  type Page,
} from '../../utils/createPaginatedSearch';
import type { FocusTarget } from '../../utils/createFocusTarget';
import { SEARCH_MIN_CHARS } from '../../utils/serverSearch';

export interface AsyncComboboxProps<T> {
  label: string;
  /**
   * Fetch one page of options: server-filtered by `search`, at `offset` into
   * the full result set. Returns the page (rows + grand total) or undefined on
   * a failed fetch. The caller owns the query; this component owns the
   * fetch/accumulate/paging loop and the widget. Pass `signal` on to
   * graphqlFetch: it is aborted when a newer search replaces this one.
   */
  fetchPage: (
    search: string,
    offset: number,
    signal: AbortSignal
  ) => Promise<Page<T> | undefined>;
  /**
   * Everything besides the search text that `fetchPage` reads, as a string
   * ('' for nothing else): an answer is reused only for the same text and key
   * (createPaginatedSearch › reuseKey). Omitted, answers aren't reused.
   */
  reuseKey?: () => string;
  /**
   * False to never show a remembered answer again, while the key still stops
   * a request repeating the one just made (createPaginatedSearch › remember).
   * Default true.
   */
  remember?: boolean;
  /** The plain-text label of an item — the input text + a11y name. */
  itemToString: (item: T) => string;
  /**
   * The text the loaded rows are narrowed by while the server's answer is
   * pending or the text is one letter (defaults to itemToString). Give it
   * everything the server searches (a code as well as the name), so the
   * narrowed rows match what the search would find.
   */
  matchText?: (item: T) => string;
  /** Unique string key per item (selection identity + form value). */
  itemToValue: (item: T) => string;
  /** Rich per-option rendering; defaults to the plain itemToString label. */
  renderItem?: (item: T) => JSX.Element;
  /**
   * The controlled selection key (an itemToValue). For a picker controlled by a
   * bare id whose row is already among the loaded page (e.g. a just-picked
   * item). Callers that hold the whole selected node should pass `selected`
   * instead — it also resolves the value.
   */
  value?: string;
  /**
   * The selected node, when the caller already holds it (e.g. a detail toolbar
   * showing the record's current supplier/customer). Seeded into the option
   * list — while it matches the typed query — so a controlled selection's label
   * shows even before its page is fetched. Also supplies the controlled value
   * when `value` isn't given.
   */
  selected?: T;
  /**
   * Per-option disabled predicate — the option is listed but not selectable
   * (e.g. an on-hold party), exposed as aria-disabled.
   */
  itemDisabled?: (item: T) => boolean;
  /** The picked item, or null when the selection is cleared. */
  onSelect: (item: T | null) => void;
  placeholder?: string;
  hideLabel?: boolean;
  /** InfoTooltip beside the label — passed through to the Combobox. */
  labelInfo?: JSX.Element;
  /** A trailing in-field action — passed through to the Combobox. */
  endAction?: JSX.Element;
  disabled?: boolean;
  error?: string;
  /** Marks the field required — passed through to the Combobox's label. */
  required?: boolean;
  /** Hint text shown below the input (below the error, when both). Passed
   * through to the Combobox. */
  helperText?: string;
  /** Whether the selection can be cleared (default true). */
  clearable?: boolean;
  /** Control size, forwarded to the Combobox — `small` for a header field
   * cluster's compact row (see ui/layout/Header/HeaderToolbar). */
  size?: 'default' | 'small';
  /** Width cap — the Combobox's own vocabulary, opt-in (default `full`). */
  width?: 'compact' | 'short' | 'long' | 'full';
  /**
   * Popup width — the Combobox's own prop, forwarded. `false` lets the popup
   * size to its content (floored at the trigger's width, capped so it stays on
   * screen) instead of matching the trigger, for a picker whose option text can
   * outrun a narrow field. See Combobox's `matchTriggerWidth`.
   */
  matchTriggerWidth?: boolean;
  class?: string;
  /** `data-testid` for the text input (locale-stable test hook). */
  inputTestId?: string;
  /**
   * A `createFocusTarget()` handle bound to the text input — for an owner that
   * focuses this picker after an action. Passed through to the Combobox.
   */
  focusTarget?: FocusTarget;
  /**
   * Status text shown when a settled search matched nothing — a domain
   * message (e.g. the patient picker's "No matching patients"). Passed through
   * to the Combobox; defaults there to a translated "No results".
   */
  noResultsMessage?: string;
  /**
   * Status text shown while nothing has been typed — the type-to-search
   * prompt of a picker whose `fetchPage` returns nothing for the empty query.
   * Passed through to the Combobox, where it defaults to `noResultsMessage`.
   */
  emptyQueryMessage?: string;
  /**
   * An action row pinned under the options (e.g. the patient picker's "Create
   * patient" entry). Handed the typed text as an ACCESSOR, not a value —
   * server-mode callers usually show theirs only once a search has been made,
   * and gating inside the slot (a `<Show>`) keeps the row itself stable
   * instead of rebuilding it on every keystroke.
   */
  listboxFooter?: (query: () => string) => JSX.Element;
}

/*
 * A server-side-filtered, infinite-scroll combobox: the shared Combobox wired
 * to the paginated-search loop (createPaginatedSearch). Typing refetches from
 * the backend (the caller's `fetchPage`), scrolling near the bottom loads the
 * next page, and a controlled selection (`value`/`selected`) shows even before
 * its page loads.
 *
 * This is the generic engine the domain search selectors are built on
 * (ItemSearch, NameSearch, …): each supplies a `fetchPage` (its query) + row
 * rendering and holds no combobox/pagination plumbing of its own.
 * The Combobox itself stays the client-mode (whole-list) primitive; this is its
 * async twin.
 *
 * Deferred first fetch: the page waits for the first open (`ensure` via
 * onOpenChange), so a select that mounts with a detail view but is never
 * opened never fetches. A pre-set `selected` still shows its label immediately
 * — it's seeded into the list, and with no fetch on mount there are no options
 * to blank it out.
 *
 * Stale-options window: between a keystroke and its (debounced) refetch
 * landing, the held rows answer the PREVIOUS query. They're shown
 * client-filtered against the current text (see `base`) so every visible
 * option always matches what's typed — without this, scanner-speed input
 * (code + immediate Enter) commits the old list's first item (#318).
 */
export const AsyncCombobox = <T,>(
  props: AsyncComboboxProps<T>
): JSX.Element => {
  // Created ONCE so accumulated pages + debounce keep a stable owner. Deferred
  // (`eager: false`): the first page waits for the first open (see
  // onOpenChange).
  const search = createPaginatedSearch<T>({
    fetchPage: (value, offset, signal) =>
      props.fetchPage(value, offset, signal),
    // Read once: whether a picker has a key doesn't change while open.
    // eslint-disable-next-line solid/reactivity -- the accessor is read per fetch
    reuseKey: props.reuseKey && (() => props.reuseKey?.() ?? ''),
    remember: () => props.remember ?? true,
    eager: false,
  });

  // What the user has typed — so the seed below drops out of a search it
  // doesn't match, and the interim filter below knows what to match against.
  const [query, setQuery] = createSignal('');

  // The rows the widget may show. While the server's answer is current
  // (`!pending`), that's the fetched page as-is. While the typed text is AHEAD
  // of the server — debounce window + request latency — the held rows belong to
  // the PREVIOUS query and are client-filtered against the current text
  // (case-insensitive substring on itemToString, approximating the server
  // filter), so a scanner-speed type-and-Enter can never commit an option that
  // doesn't match what was typed (#318). The interim list is only as good as
  // the held page (~one page of the old query), which is fine: when the real
  // page-0 response lands, `pending` drops and it replaces this wholesale.
  // A MEMO, not a plain getter: the array identity must change only when its
  // contents do. Read on every render pass, a getter hands back a fresh array
  // each time, and `items` below inherits that churn — which is load-bearing,
  // see its note.
  //
  // One letter is never searched for (search.tooShort): the held rows answer
  // the blank search, so they are narrowed the same way until a second letter
  // goes to the server.
  const matchText = (item: T) => (props.matchText ?? props.itemToString)(item);
  const base = createMemo((): T[] => {
    if (!search.pending() && !search.tooShort()) return search.items();
    const needle = query().toLocaleLowerCase();
    if (!needle) return search.items();
    return search
      .items()
      .filter(i => matchText(i).toLocaleLowerCase().includes(needle));
  });

  // The caller's selected node leads the list (deduped) so a controlled value
  // resolves even before its page is fetched. We seed it when it either matches
  // the typed query OR IS the controlled `value` prop: the latter guarantees a
  // controlled selection's label never blanks — e.g. when the parent advances
  // the value externally ("OK & next" steps to a new item) while the input
  // still holds the previous item's text as a stale, non-matching query. We
  // still drop an unmatched seed that ISN'T the current value, so a free-text
  // search doesn't sort a stale seed above real matches or mask "no matches".
  //
  // isControlledValue MUST check props.value (not the derived value() getter):
  // when a caller only passes `selected` (no separate `value` id — e.g.
  // PatientSearch), value() is DEFINED as itemToValue(selected), so comparing
  // against it is a tautology — the seed would pin to the top of every search
  // regardless of what's typed, masking real matches (found via prescriptions'
  // "changing the patient" — typing a new patient's name kept showing the
  // CURRENTLY-selected one as the first, always-clickable option).
  //
  // The seed CAN be a label-only fallback: some callers fill its non-label
  // fields — e.g. availableUnits — with placeholder zeros when the real values
  // aren't known until the item's own page is fetched (others pass a fully
  // populated seed — e.g. ItemSearch reseeds the option the user just picked).
  // So once `base()` has fetched a real row for this key, that row must WIN
  // over the seed rather than being replaced by it — otherwise a stub's
  // placeholder fields (e.g. "0 Units") permanently shadow the real,
  // freshly-fetched data for as long as the item stays the controlled selection
  // (#549).
  //
  // A MEMO for the same reason as `base`, and here it is load-bearing rather
  // than merely tidy: Kobalte owns the input's text and resyncs it from its
  // selection whenever its selectedKeys signal RE-EMITS (its
  // `on(selectedKeys, resetInputValue)`). A fresh array identity per read made
  // Combobox's `on([value, items])` selection-sync effect re-run on every
  // render pass, which re-emitted that signal mid-typing — so each keystroke
  // was overwritten by the selected item's label and the field could never be
  // retyped over (you could not change a prescription's patient).
  const items = createMemo((): T[] => {
    const seed = props.selected;
    if (!seed) return base();
    const key = props.itemToValue(seed);
    const rest = base().filter(i => props.itemToValue(i) !== key);
    const real = base().find(i => props.itemToValue(i) === key);
    if (real) return [real, ...rest];
    const needle = query().toLocaleLowerCase();
    const seedMatches =
      !needle || matchText(seed).toLocaleLowerCase().includes(needle);
    const isControlledValue = props.value !== undefined && props.value === key;
    if (!seedMatches && !isControlledValue) return base();
    return [seed, ...rest];
  });

  const value = () =>
    props.value ??
    (props.selected ? props.itemToValue(props.selected) : undefined);

  // What `loading` means to the Combobox: "show a Loading row instead of the
  // list". With the interim filter above there's usually something sensible to
  // show while a fetch is pending, so we only signal loading when the filtered
  // interim list is EMPTY — blanking a non-empty interim list would reintroduce
  // the list-blink the filter exists to avoid. While pending with nothing to
  // show, loading (not "no matches") is the honest state: the in-flight page-0
  // fetch — or the one the debounce is about to fire — can still produce rows.
  //
  // Judged on `base()`, the FETCHED rows, not on `items()`: the seed is the
  // caller's own selection, not an answer to anything. Counting it hid this
  // state exactly where it matters — a picker reopened on a selection, its
  // abandoned rows dropped, showing the selected item as if it were the only
  // one in the catalogue while the real page was still on its way (#985).
  const loading = () => search.pending() && base().length === 0;

  return (
    <Combobox<T>
      label={props.label}
      hideLabel={props.hideLabel}
      labelInfo={props.labelInfo}
      endAction={props.endAction}
      class={props.class}
      disabled={props.disabled}
      error={props.error}
      required={props.required}
      helperText={props.helperText}
      clearable={props.clearable}
      size={props.size}
      width={props.width}
      matchTriggerWidth={props.matchTriggerWidth}
      placeholder={props.placeholder}
      inputTestId={props.inputTestId}
      focusTarget={props.focusTarget}
      // Too short to search: nothing in the loaded rows matches the letter,
      // but the server was never asked, so say to type more rather than
      // "no matches" (or the caller's own no-matches copy).
      noResultsMessage={
        search.tooShort()
          ? t('control.search.below-min-chars', { minChars: SEARCH_MIN_CHARS })
          : props.noResultsMessage
      }
      // Some loaded rows match one letter, but more rows are on the server:
      // say the list isn't all of them, so it isn't taken as complete.
      statusNote={
        search.tooShort() && search.hasMore()
          ? t('control.search.below-min-chars', { minChars: SEARCH_MIN_CHARS })
          : undefined
      }
      emptyQueryMessage={props.emptyQueryMessage}
      listboxFooter={props.listboxFooter?.(query)}
      items={items()}
      loading={loading()}
      loadingMore={search.loadingMore()}
      value={value()}
      itemToString={props.itemToString}
      itemToValue={props.itemToValue}
      itemDisabled={props.itemDisabled}
      renderItem={props.renderItem}
      // What arrives here is the QUERY, already judged by the widget that owns
      // the input and the selection: Kobalte resyncs the input text from its
      // selection (on a pick, and whenever a new value/selected prop lands —
      // e.g. the stocktake line-edit modal opening on a row), and Combobox
      // hands those label echoes over as '' rather than as a search for the
      // row's own label. That judgement can't be made from here: it needs the
      // selection AS THE WIDGET HOLDS IT, which on a fresh pick is a round trip
      // ahead of our `selected` prop — a race that decided, per open, whether
      // this picker searched for a label the catalogue can't match (#985).
      //
      // Idempotent, because a resync re-reports text we already hold: without
      // this, every reopen of a committed picker would refetch page 0.
      onInputChange={next => {
        if (next === query()) return;
        setQuery(next);
        search.setSearch(next);
      }}
      onOpenChange={open => {
        if (open) return search.ensure();
        // Closing without picking ABANDONS the search — the typed text AND the
        // rows fetched for it (see search.reset), so the next open starts from
        // the full list instead of presenting one spent query as the whole
        // catalogue. No request is issued to close a popup: reset re-arms the
        // deferred first fetch and the next open's `ensure()` makes it.
        //
        // Forgetting the query is also what keeps the committed selection in
        // `items` (see its seed rule): Kobalte looks the selection up in that
        // list to restore the input's text as the field closes, and with a
        // stale query still narrowing the list the lookup misses and the field
        // blanks — reading as "the patient was deleted" on a field that cannot
        // be emptied.
        setQuery('');
        search.reset();
      }}
      onReachEnd={() => search.loadMore()}
      onChange={item => props.onSelect(item)}
    />
  );
};
