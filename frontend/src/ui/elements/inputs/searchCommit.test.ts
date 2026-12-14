import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSearchCommit, SEARCH_DEBOUNCE_MS } from './searchCommit';

/*
 * The free-text search's request behaviour, from
 * spec/ui-standards/inputs.md › Server-bound input: typing reaches the query
 * once per pause (500 ms by default), a pause on one letter isn't searched for,
 * Enter or blur settles it at once (only Enter applies one letter), a field
 * that matches a whole value applies one character on a pause, a value
 * pending at teardown is dropped, and
 * re-applying the value the query already has issues nothing.
 */

const setup = (debounceMs?: number, initial = '', exactMatch = false) => {
  const [committed, setCommitted] = createSignal(initial);
  const searches: string[] = [];
  let dispose = () => {};
  const commit = createRoot(d => {
    dispose = d;
    return createSearchCommit({
      committed,
      onSearch: value => {
        searches.push(value);
        setCommitted(value);
      },
      debounceMs,
      exactMatch,
    });
  });
  return { commit, committed, setCommitted, searches, dispose };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('free-text search: typing is debounced before it reaches the query', () => {
  it('shows each keystroke at once but searches once, 500 ms after the last', () => {
    const { commit, searches } = setup();
    commit.input('p');
    commit.input('pa');
    commit.input('par');
    expect(commit.shown()).toBe('par');
    expect(searches).toEqual([]);

    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
    expect(searches).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(searches).toEqual(['par']);
    expect(commit.shown()).toBe('par');
  });

  it('restarts the wait on every keystroke', () => {
    const { commit, searches } = setup();
    commit.input('ab');
    vi.advanceTimersByTime(400);
    commit.input('abc');
    vi.advanceTimersByTime(400);
    expect(searches).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(searches).toEqual(['abc']);
  });

  it('honours a different wait', () => {
    const { commit, searches } = setup(800);
    commit.input('xy');
    vi.advanceTimersByTime(500);
    expect(searches).toEqual([]);
    vi.advanceTimersByTime(300);
    expect(searches).toEqual(['xy']);
  });

  it('applies every keystroke at once with no wait, for a set narrowed in memory', () => {
    const { commit, searches } = setup(0);
    commit.input('a');
    commit.input('ab');
    expect(searches).toEqual(['a', 'ab']);
  });
});

describe('free-text search: one letter is not searched for (#3359)', () => {
  it('a pause on one letter searches nothing, and the field keeps the letter', () => {
    const { commit, searches } = setup();
    commit.input('p');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual([]);
    expect(commit.shown()).toBe('p');

    // Spaces at either end don't count towards the two.
    commit.input(' p ');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual([]);

    commit.input('pa');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual(['pa']);
  });

  it('deleting back to one letter takes the query back to everything', () => {
    const { commit, committed, searches } = setup(undefined, 'para');
    commit.input('p');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual(['']);
    expect(committed()).toBe('');
    expect(commit.shown()).toBe('p');
  });

  it('Enter applies one letter: a deliberate choice, not a pause', () => {
    const { commit, searches } = setup();
    commit.input('p');
    commit.submit('p');
    expect(searches).toEqual(['p']);
  });

  it('leaving the box on one letter is a pause, not a search for it', () => {
    const { commit, searches } = setup();
    commit.input('p');
    commit.flush('p');
    expect(searches).toEqual([]);
    expect(commit.shown()).toBe('p');

    // From a longer search: the query goes back to everything.
    const longer = setup(undefined, 'para');
    longer.commit.input('p');
    longer.commit.flush('p');
    expect(longer.searches).toEqual(['']);
    expect(longer.commit.shown()).toBe('p');
  });

  it('leaving the box keeps one letter applied with Enter', () => {
    const { commit, committed, searches } = setup();
    commit.input('p');
    commit.submit('p');
    commit.flush('p');
    expect(searches).toEqual(['p']);
    expect(committed()).toBe('p');
  });

  it('a one-letter filter restored from the URL survives the box being tabbed through', () => {
    const { commit, searches } = setup(undefined, 'p');
    commit.flush('p');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual([]);
    expect(commit.shown()).toBe('p');
  });

  it('a letter held after a pause gives way when the filter is changed from outside', () => {
    const { commit, setCommitted } = setup(undefined, 'para');
    commit.input('p');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(commit.shown()).toBe('p');
    // Browser back to an earlier search
    setCommitted('stock');
    expect(commit.shown()).toBe('stock');
  });

  it('a field matching a whole value (an invoice number) applies one digit on a pause', () => {
    const { commit, searches } = setup(undefined, '', true);
    commit.input('7');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual(['7']);
    commit.input('8');
    commit.flush('8');
    expect(searches).toEqual(['7', '8']);
  });
});

describe('free-text search: Enter or blur applies the text at once', () => {
  it('searches without waiting out the timer, and only once', () => {
    const { commit, searches } = setup();
    commit.input('para');
    commit.flush('para');
    expect(searches).toEqual(['para']);
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual(['para']);

    commit.input('parac');
    commit.submit('parac');
    expect(searches).toEqual(['para', 'parac']);
  });
});

describe('free-text search: a value pending at teardown is dropped', () => {
  it('never searches after the field has gone, even on a late blur', () => {
    const { commit, searches, dispose } = setup();
    commit.input('para');
    dispose();
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    commit.flush('para');
    expect(searches).toEqual([]);
  });
});

describe('free-text search: the same value issues no new search', () => {
  it('does not search when the text comes back to the committed value', () => {
    const { commit, searches } = setup(undefined, 'para');
    commit.input('par');
    commit.input('para');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    commit.flush('para');
    expect(searches).toEqual([]);
  });
});

describe('free-text search: clearing is a discrete choice', () => {
  it('searches for nothing at once and drops any pending text', () => {
    const { commit, searches } = setup(undefined, 'para');
    commit.input('parac');
    commit.clear();
    expect(searches).toEqual(['']);
    expect(commit.shown()).toBe('');
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual(['']);
  });

  it('issues nothing when the query is already empty', () => {
    const { commit, searches } = setup();
    commit.input('a');
    commit.clear();
    expect(searches).toEqual([]);
    expect(commit.shown()).toBe('');
  });
});
