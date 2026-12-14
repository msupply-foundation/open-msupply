import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * Enter in a search box (spec/keyboard KB-E6, #3359): it applies the search,
 * one letter included, and is the box's own, so a Dialog the box sits in
 * doesn't also take it as its confirming action (the Dialog skips an Enter
 * whose default is prevented). TextField is a stand-in that records its
 * props, so this runs without a DOM.
 */

type FieldProps = {
  onInput: (e: unknown) => void;
  onKeyDown: (e: unknown) => void;
};
const field = vi.hoisted(() => ({
  props: undefined as FieldProps | undefined,
}));

// In place before the component loads: its module registers Solid's
// delegated listeners (the clear button's click) on the document.
vi.hoisted(() => {
  const fakeDocument = {
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('window', { document: fakeDocument });
});

vi.mock('./TextField', () => ({
  TextField: (p: FieldProps) => {
    field.props = p;
    return null;
  },
}));
vi.mock('../../../intl', () => ({ t: (key: string) => key }));

import { SearchField } from './SearchField';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  vi.useRealTimers();
});

const render = (onSearch: (value: string) => void) => {
  createRoot(d => {
    dispose = d;
    SearchField({ value: '', onSearch, label: 'Search' });
  });
  return field.props!;
};

const key = (k: string, value: string) => {
  const event = {
    key: k,
    currentTarget: { value },
    preventDefault: vi.fn(),
  };
  return event;
};

describe('Enter in a search box', () => {
  it('applies one letter at once and keeps Enter from the dialog around it', () => {
    vi.useFakeTimers();
    const onSearch = vi.fn();
    const p = render(onSearch);
    p.onInput({ currentTarget: { value: 'a' } });
    const enter = key('Enter', 'a');
    p.onKeyDown(enter);
    expect(onSearch).toHaveBeenCalledWith('a');
    expect(enter.preventDefault).toHaveBeenCalled();
  });

  it('leaves other keys alone', () => {
    const p = render(vi.fn());
    const other = key('ArrowDown', '');
    p.onKeyDown(other);
    expect(other.preventDefault).not.toHaveBeenCalled();
  });
});
