import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSearchCommit, SEARCH_DEBOUNCE_MS } from './searchCommit';

/*
 * The free-text search's request behaviour, from
 * spec/ui-standards/inputs.md › Server-bound input: typing reaches the query
 * once per pause (400 ms by default), Enter or blur applies at once, a value
 * pending at teardown is dropped, and re-applying the value the query already
 * has issues nothing.
 */

const setup = (debounceMs?: number, initial = '') => {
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
    });
  });
  return { commit, committed, searches, dispose };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('free-text search: typing is debounced before it reaches the query', () => {
  it('shows each keystroke at once but searches once, 400 ms after the last', () => {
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
    vi.advanceTimersByTime(300);
    commit.input('abc');
    vi.advanceTimersByTime(300);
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

describe('free-text search: Enter or blur applies the text at once', () => {
  it('searches without waiting out the timer, and only once', () => {
    const { commit, searches } = setup();
    commit.input('para');
    commit.flush('para');
    expect(searches).toEqual(['para']);
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(searches).toEqual(['para']);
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
