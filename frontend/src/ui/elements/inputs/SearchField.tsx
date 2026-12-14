import { Show } from 'solid-js';
import { CloseIcon, SearchIcon } from '../../icons';
import { t } from '../../../intl';
import { TextField } from './TextField';
import { createSearchCommit } from './searchCommit';
import styles from './SearchField.module.css';

export interface SearchFieldProps {
  /** The value the query runs on. The parent owns it (often in the URL). */
  value: string;
  /** Applies a new search. Called only when the value changes. */
  onSearch: (value: string) => void;
  /**
   * The accessible name. Not shown: the placeholder and icon say what it is.
   */
  label: string;
  /** The hint inside the empty field, such as "Search by name or code". */
  placeholder?: string;
  /**
   * Wait after the last keystroke before searching (default 500 ms, and a
   * pause on one character isn't searched for). 0 searches on every
   * keystroke, for a set already loaded and narrowed in memory.
   */
  debounceMs?: number;
  disabled?: boolean;
  /**
   * `data-testid` for the input (default `search-input`, the shared id in
   * e2e/TESTIDS.md). The clear button takes `<id>-clear`.
   */
  'data-testid'?: string;
}

/*
 * Free-text search: one box whose text narrows a list, placed in a table's
 * filter bar beside the FilterBar or above a list in a dialog. The registry's
 * "Free-text search / filter" role (spec/ui-standards/components.md); the
 * filter-menu case stays the FilterBar's.
 *
 * A TextField with a magnifier at its start and a clear button at its end, so
 * its frame, focus ring and sizes are the inputs' own. What it adds is when
 * the search is applied (createSearchCommit, spec/ui-standards/inputs.md ›
 * Server-bound input): typing waits for a pause, Enter or blur settles it at
 * once (only Enter applies a single letter), the clear button applies at
 * once, and text pending when the field goes away is dropped.
 */
export const SearchField = (props: SearchFieldProps) => {
  const commit = createSearchCommit({
    committed: () => props.value,
    onSearch: value => props.onSearch(value),
    // Read once: the wait is a property of the list the box searches, which
    // doesn't change while the box is on screen.
    // eslint-disable-next-line solid/reactivity
    debounceMs: props.debounceMs,
  });
  const testId = () => props['data-testid'] ?? 'search-input';
  let input: HTMLInputElement | undefined;

  return (
    <TextField
      class={styles.field}
      type="search"
      enterkeyhint="search"
      autocomplete="off"
      size="small"
      label={props.label}
      hideLabel
      placeholder={props.placeholder}
      disabled={props.disabled}
      data-testid={testId()}
      ref={el => (input = el)}
      value={commit.shown()}
      onInput={e => commit.input(e.currentTarget.value)}
      // Enter is the search's own (KB-E6): inside a dialog it must not also
      // run the dialog's confirming action.
      onKeyDown={e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        commit.submit(e.currentTarget.value);
      }}
      onBlur={e => commit.flush(e.currentTarget.value)}
      startAdornment={<SearchIcon />}
      endAction={
        <Show when={commit.shown() !== ''}>
          <button
            type="button"
            class={styles.clear}
            data-testid={`${testId()}-clear`}
            aria-label={t('common.clear')}
            title={t('common.clear')}
            disabled={props.disabled}
            // Keeps focus in the box, so pressing the button doesn't blur it
            // first and search for the text it is about to clear.
            onMouseDown={e => e.preventDefault()}
            // The button leaves with the text, so focus goes back to the box
            // rather than to the page.
            onClick={() => {
              commit.clear();
              input?.focus();
            }}
          >
            <CloseIcon />
          </button>
        </Show>
      }
    />
  );
};
