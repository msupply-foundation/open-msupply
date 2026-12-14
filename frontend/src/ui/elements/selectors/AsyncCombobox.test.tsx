import { createRoot } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Page } from '../../utils/createPaginatedSearch';
import { SEARCH_DEBOUNCE_MS } from '../../utils/serverSearch';

/*
 * One letter isn't searched for on the server (spec/ui-standards/inputs.md ›
 * Server-bound input, #3359): the picker narrows the rows it already has, and
 * when none match it says to type more instead of "no matches", since the
 * server was never asked.
 *
 * The Combobox is stubbed to capture its props: what's under test is what
 * AsyncCombobox hands it (the rows and the empty-list message).
 */
type ComboboxProps = {
  items: { name: string }[];
  loading: boolean;
  noResultsMessage?: string;
  onInputChange: (text: string) => void;
  onOpenChange: (open: boolean) => void;
};
let combobox: ComboboxProps | undefined;
vi.mock('./Combobox', () => ({
  Combobox: (props: ComboboxProps) => {
    // eslint-disable-next-line solid/reactivity -- kept to read its getters later
    combobox = props;
    return null;
  },
}));
vi.mock('../../../intl', () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
  tPlural: (key: string) => key,
}));

import { AsyncCombobox } from './AsyncCombobox';

type Item = { name: string };
const page = (...names: string[]): Page<Item> => ({
  nodes: names.map(name => ({ name })),
  totalCount: names.length,
});

let dispose: (() => void) | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  dispose?.();
  dispose = undefined;
  combobox = undefined;
  vi.useRealTimers();
});

const mount = () => {
  const fetchPage = vi.fn(async (search: string) =>
    search === ''
      ? page('Amoxicillin', 'Paracetamol', 'Aspirin')
      : page('Paracetamol')
  );
  createRoot(d => {
    dispose = d;
    return (
      <AsyncCombobox<Item>
        label="Item"
        fetchPage={fetchPage}
        reuseKey={() => ''}
        itemToString={item => item.name}
        itemToValue={item => item.name}
        noResultsMessage="No items"
        onSelect={() => {}}
      />
    );
  });
  if (!combobox) throw new Error('Combobox not rendered');
  return { fetchPage, combobox };
};

const names = () => combobox?.items.map(item => item.name);

describe('AsyncCombobox: one letter narrows the rows it has (#3359)', () => {
  it('narrows the loaded rows by the letter without asking the server', async () => {
    const { fetchPage, combobox: props } = mount();
    props.onOpenChange(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(names()).toEqual(['Amoxicillin', 'Paracetamol', 'Aspirin']);

    props.onInputChange('p');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(fetchPage).toHaveBeenCalledOnce();
    expect(names()).toEqual(['Paracetamol', 'Aspirin']);
    expect(props.loading).toBe(false);
  });

  it('says to type more, not "no matches", when no loaded row matches the letter', async () => {
    const { combobox: props } = mount();
    props.onOpenChange(true);
    await vi.advanceTimersByTimeAsync(0);

    props.onInputChange('z');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(names()).toEqual([]);
    expect(props.loading).toBe(false);
    expect(props.noResultsMessage).toBe(
      'control.search.below-min-chars {"minChars":2}'
    );
  });

  it('searches the server from the second letter, with the caller’s own no-matches copy', async () => {
    const { fetchPage, combobox: props } = mount();
    props.onOpenChange(true);
    await vi.advanceTimersByTimeAsync(0);

    props.onInputChange('pa');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage.mock.calls[1][0]).toBe('pa');
    expect(names()).toEqual(['Paracetamol']);
    expect(props.noResultsMessage).toBe('No items');
  });
});
