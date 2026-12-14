import { createSignal } from 'solid-js';
import { createDebounced } from '../../utils/createDebounced';
import { SEARCH_DEBOUNCE_MS, tooShortToSearch } from '../../utils/serverSearch';

/** The default wait before typed text reaches the query (ui-standards). */
export { SEARCH_DEBOUNCE_MS };

export interface SearchCommitOptions {
  /** The value the query currently runs on (the parent's, often URL-backed). */
  committed: () => string;
  /** Applies a new value to the query. Called only when the value changes. */
  onSearch: (value: string) => void;
  /**
   * Wait after the last keystroke before `onSearch`. 0 or less applies every
   * keystroke at once, for a set narrowed in memory rather than on the server.
   * Read once, when the field is created.
   */
  debounceMs?: number;
  /**
   * The query matches the whole value (an invoice number), not text that
   * contains it, so one character narrows as much as any: a pause applies it
   * like longer text. Read once, when the field is created.
   */
  exactMatch?: boolean;
}

export interface SearchCommit {
  /**
   * What the field shows: the pending text while there is some, else the
   * committed value.
   */
  shown: () => string;
  /** A keystroke: shown at once, applied after the wait. */
  input: (value: string) => void;
  /**
   * Blur: settles the text in the field now, without waiting, as a pause
   * would — one letter isn't applied. Does nothing once the field has gone, or
   * when nothing is debounced.
   */
  flush: (value: string) => void;
  /**
   * Enter: applies the text in the field now, one letter included. Does
   * nothing once the field has gone, or when nothing is debounced.
   */
  submit: (value: string) => void;
  /** The clear button: a discrete choice, applied at once. */
  clear: () => void;
}

/*
 * The free-text search's request behaviour, apart from its markup so it can be
 * tested without a DOM (spec/ui-standards/inputs.md › Server-bound input):
 *
 * - typing is continuous input, so it reaches the query once per pause, not
 *   once per key, while the field shows every key at once;
 * - typing that pauses on one letter isn't searched for (#3359): the query
 *   goes back to everything while the field keeps the letter, since one
 *   letter narrows too little to be worth a round trip;
 * - Enter or blur settles the text at once, never waiting out the timer;
 *   Enter applies one letter too, as a deliberate choice, while blur treats it
 *   like a pause — leaving the box to scroll or open a menu isn't asking for
 *   a one-letter search;
 * - a field whose query matches the whole value (exactMatch: an invoice
 *   number) applies one character on a pause, since it narrows as much as any;
 * - text still pending when the field goes away is dropped, not applied:
 *   createDebounced cancels on its owner's cleanup, so a search the user was
 *   leaving can't land after they have moved on;
 * - applying the value the query already has issues nothing.
 *
 * Call it under a reactive owner (the component) so that cleanup runs.
 */
export const createSearchCommit = (
  options: SearchCommitOptions
): SearchCommit => {
  const debounceMs = options.debounceMs ?? SEARCH_DEBOUNCE_MS;
  // undefined: nothing pending, so the field shows the committed value.
  const [draft, setDraft] = createSignal<string>();
  // While one letter is held after a pause: the value the query had then. A
  // change to the query from outside (browser back, another control) shows
  // instead of the held letter.
  let heldFrom: string | undefined;

  const apply = (value: string) => {
    heldFrom = undefined;
    if (value !== options.committed()) options.onSearch(value);
    // After onSearch, so a parent that commits synchronously moves the field
    // from the draft to the new committed value without showing the old one.
    setDraft(undefined);
  };
  // `chosen`: Enter, which applies even one letter. A pause in typing or a
  // blur doesn't: the query goes back to everything (if it isn't already) and
  // the field keeps showing the letter as the pending text.
  const settle = (value: string, chosen: boolean) => {
    // Already what the query runs on — one letter applied with Enter, or
    // restored from the URL — so leaving the field changes nothing.
    if (value === options.committed()) return apply(value);
    if (chosen || options.exactMatch || !tooShortToSearch(value))
      return apply(value);
    heldFrom = options.committed();
    if (heldFrom !== '') options.onSearch('');
  };
  const debounced = createDebounced(settle, debounceMs);

  return {
    shown: () => {
      const pending = draft();
      const now = options.committed();
      if (pending === undefined) return now;
      if (heldFrom !== undefined && now !== '' && now !== heldFrom) return now;
      return pending;
    },
    input: value => {
      if (debounceMs <= 0) return apply(value);
      heldFrom = undefined;
      setDraft(value);
      debounced(value, false);
    },
    // Through the debounce rather than straight to apply: a blur the browser
    // reports after the field has gone (Safari and Firefox can) then runs
    // nothing, because createDebounced runs nothing once its owner is gone.
    flush: value => {
      if (debounceMs <= 0) return;
      setDraft(value);
      debounced(value, false);
      debounced.flush();
    },
    submit: value => {
      if (debounceMs <= 0) return;
      setDraft(value);
      debounced(value, true);
      debounced.flush();
    },
    clear: () => {
      debounced.cancel();
      apply('');
    },
  };
};
