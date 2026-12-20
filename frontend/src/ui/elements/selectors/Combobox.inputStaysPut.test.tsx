// No DOM here: fakeDom is imported first, so it's installed before Solid loads.
import '../../utils/fakeDom';
import type { FakeElement } from '../../utils/fakeDom';
import { children, createRoot, createSignal, type JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * Typing must never move the input (kdd/solid-reactivity-pitfalls § No
 * remounts on interaction). The magnifier (before the input) and the clear
 * button (after it) swap in one update whenever the selection empties: typing
 * over it, or a caller resetting `value`. As bare siblings in the control,
 * Solid reconciled that by REPLACING the input with the magnifier and
 * inserting it again, and a browser drops focus from an element taken out of
 * the page, so the field lost focus after one keystroke (#3256).
 *
 * Kobalte is stubbed down to the one part that matters: its Control resolves
 * its children with `children()` and renders them as one list into its div,
 * as `ComboboxControlChild` does (@kobalte/core 0.13), so the reconcile under
 * test is the real one.
 */
vi.mock('@kobalte/core/combobox', () => {
  const Pass = (p: { children?: JSX.Element }) => <>{p.children}</>;
  const Nothing = () => null;
  return {
    Root: Pass,
    Label: Nothing,
    Control: (p: { class?: string; children?: JSX.Element }) => {
      const resolved = children(() => p.children);
      return (
        <div class={p.class} data-part="control">
          {resolved()}
        </div>
      );
    },
    Input: (p: { ref?: (el: HTMLInputElement) => void; class?: string }) => (
      <input ref={p.ref} class={p.class} data-part="input" />
    ),
    Trigger: (p: { children?: JSX.Element }) => (
      <button data-part="trigger">{p.children}</button>
    ),
    Icon: Pass,
    Portal: Nothing,
    Content: Nothing,
    Listbox: Nothing,
    Item: Nothing,
    ItemLabel: Nothing,
    Section: Nothing,
    Description: Nothing,
    ErrorMessage: Nothing,
  };
});
vi.mock('./HighlightFirstMatch', () => ({ HighlightFirstMatch: () => null }));
vi.mock('../../icons', () => ({
  SearchIcon: () => '',
  CloseIcon: () => '',
  ChevronDownIcon: () => '',
  AlertCircleIcon: () => '',
  WarningIcon: () => '',
}));
vi.mock('../../../intl', () => ({
  t: (key: string) => key,
  tPlural: (key: string) => key,
}));

import { Combobox } from './Combobox';

type Item = { id: string; name: string };
// Past the magnifier's threshold (10), so it shows whenever the field is empty.
const ITEMS: Item[] = Array.from({ length: 15 }, (_, i) => ({
  id: `item-${i}`,
  name: `Item ${i}`,
}));

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const mount = () => {
  const [value, setValue] = createSignal<string | undefined>('item-3');
  const root = createRoot(d => {
    dispose = d;
    return (
      <div>
        <Combobox<Item>
          label="Item"
          items={ITEMS}
          itemToString={item => item.name}
          itemToValue={item => item.id}
          value={value()}
        />
      </div>
    );
  }) as unknown as FakeElement;
  const control = root
    .all()
    .find(el => el.attributes.get('data-part') === 'control')!;
  const input = root
    .all()
    .find(el => el.attributes.get('data-part') === 'input')!;
  // Every node the control lets go of, in order.
  const removed: unknown[] = [];
  const removeChild = control.removeChild.bind(control);
  control.removeChild = node => {
    removed.push(node);
    return removeChild(node);
  };
  return { control, input, removed, setValue };
};

describe('Combobox: the input stays put while its neighbours change (#3256)', () => {
  it('emptying the selection shows the magnifier and hides the clear button without moving the input', () => {
    const { control, input, removed, setValue } = mount();
    input.focus();
    // Held: the clear button is there and the magnifier is not.
    expect(
      control.all().some(el => el.tagName === 'button' && el !== control)
    ).toBe(true);

    setValue(undefined);

    expect(removed).not.toContain(input);
    expect(input.parentNode).toBe(control);
    expect(document.activeElement).toBe(input);
  });

  it('a selection made again hides the magnifier and shows the clear button without moving the input', () => {
    const { input, removed, setValue } = mount();
    setValue(undefined);
    input.focus();
    removed.length = 0;

    setValue('item-7');

    expect(removed).not.toContain(input);
    expect(document.activeElement).toBe(input);
  });
});
