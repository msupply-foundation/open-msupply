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
   * Enter or blur: applies the text in the field now, without waiting. Does
   * nothing once the field has gone, or when nothing is debounced.
   */
  flush: (value: string) => void;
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
 * - Enter or blur applies the text at once, never waiting out the timer, and
 *   applies one letter too: it is a deliberate choice, not a pause;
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

  const apply = (value: string) => {
    if (value !== options.committed()) options.onSearch(value);
    // After onSearch, so a parent that commits synchronously moves the field
    // from the draft to the new committed value without showing the old one.
    setDraft(undefined);
  };
  // `chosen`: Enter or blur, which applies even one letter. A pause in typing
  // doesn't: the query goes back to everything (if it isn't already) and the
  // field keeps showing the letter as the pending text.
  const settle = (value: string, chosen: boolean) => {
    if (chosen || !tooShortToSearch(value)) return apply(value);
    if (options.committed() !== '') options.onSearch('');
  };
  const debounced = createDebounced(settle, debounceMs);

  return {
    shown: () => draft() ?? options.committed(),
    input: value => {
      if (debounceMs <= 0) return apply(value);
      setDraft(value);
      debounced(value, false);
    },
    // Through the debounce rather than straight to apply: a blur the browser
    // reports after the field has gone (Safari and Firefox can) then runs
    // nothing, because createDebounced runs nothing once its owner is gone.
    flush: value => {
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
