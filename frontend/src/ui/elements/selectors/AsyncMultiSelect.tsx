import { createMemo, createSignal, type JSX } from 'solid-js';
import { MultiSelect } from './MultiSelect';
import {
  createPaginatedSearch,
  type Page,
} from '../../utils/createPaginatedSearch';

export interface AsyncMultiSelectProps<T> {
  label: string;
  /**
   * Fetch one page of options, server-filtered by `search`, at `offset` into
   * the full result. Undefined on a failed fetch. As AsyncCombobox's.
   */
  fetchPage: (
    search: string,
    offset: number,
    signal: AbortSignal
  ) => Promise<Page<T> | undefined>;
  /** The plain-text label of an item: its tag and accessible name. */
  itemToString: (item: T) => string;
  /** Unique string key per item (selection identity). */
  itemToValue: (item: T) => string;
  renderItem?: (item: T) => JSX.Element;
  /**
   * Controlled selection, held as whole items: a picked item can be on no
   * page the user has loaded, and its tag still needs a label.
   */
  selectedItems: T[];
  onChange: (items: T[]) => void;
  placeholder?: string;
  helperText?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  width?: 'compact' | 'short' | 'long' | 'full';
  inputTestId?: string;
  class?: string;
}

/*
 * The server-fed MultiSelect: typing refetches from the backend, scrolling
 * near the end loads the next page, and the picked items keep their tags
 * whatever page is showing. The many-value twin of AsyncCombobox, built the
 * same way: createPaginatedSearch owns the paging, MultiSelect's server mode
 * the widget. For a list too long to hand MultiSelect whole (every store on a
 * central server).
 *
 * As AsyncCombobox: the first page waits for the first open; between a
 * keystroke and its refetch landing, the held rows are filtered against the
 * typed text so every visible option matches it; and closing abandons the
 * search, so the next open starts from the full list.
 */
export const AsyncMultiSelect = <T,>(
  props: AsyncMultiSelectProps<T>
): JSX.Element => {
  const search = createPaginatedSearch<T>({
    fetchPage: (value, offset, signal) =>
      props.fetchPage(value, offset, signal),
    eager: false,
  });
  const [query, setQuery] = createSignal('');

  // A memo so the array changes identity only when its contents do.
  const items = createMemo((): T[] => {
    if (!search.pending()) return search.items();
    const needle = query().toLocaleLowerCase();
    if (!needle) return search.items();
    return search
      .items()
      .filter(i => props.itemToString(i).toLocaleLowerCase().includes(needle));
  });

  return (
    <MultiSelect<T>
      label={props.label}
      class={props.class}
      width={props.width}
      placeholder={props.placeholder}
      helperText={props.helperText}
      error={props.error}
      required={props.required}
      disabled={props.disabled}
      inputTestId={props.inputTestId}
      items={items()}
      itemToString={props.itemToString}
      itemToValue={props.itemToValue}
      renderItem={props.renderItem}
      selectedItems={props.selectedItems}
      onChange={props.onChange}
      loading={search.pending() && items().length === 0}
      loadingMore={search.loadingMore()}
      // Kobalte re-reports text it already holds; that is not a new search.
      onInputChange={next => {
        if (next === query()) return;
        setQuery(next);
        search.setSearch(next);
      }}
      onOpenChange={open => {
        if (open) return search.ensure();
        setQuery('');
        search.reset();
      }}
      onReachEnd={() => search.loadMore()}
    />
  );
};
