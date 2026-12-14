import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * Reusing an earlier answer (spec/ui-standards/inputs.md › Server-bound input,
 * #3359) is safe only while everything the fetch reads is in the reuse key.
 * The "already on the document" badges come from a probe that rides the
 * fetch and reads the caller's lines, which a draft can change without a
 * save, so an item search showing them never shows a remembered answer.
 *
 * AsyncCombobox is stubbed to capture what ItemSearch hands it.
 */
type ComboboxProps = { reuseKey?: () => string; remember?: boolean };
let combobox: ComboboxProps | undefined;
vi.mock('../../ui/elements/selectors/AsyncCombobox', () => ({
  AsyncCombobox: (props: ComboboxProps) => {
    // eslint-disable-next-line solid/reactivity -- kept to read its getters later
    combobox = props;
    return null;
  },
}));

import { ItemSearch } from './ItemSearch';

afterEach(() => {
  combobox = undefined;
});

const mount = (withBadges: boolean, excludeItemIds?: () => string[]) =>
  createRoot(dispose => {
    ItemSearch({
      label: 'Item',
      storeId: 'store',
      onSelect: () => {},
      get excludeItemIds() {
        return excludeItemIds?.();
      },
      presentInDocument: withBadges
        ? { probe: () => Promise.resolve([]), label: 'On it' }
        : undefined,
    });
    return dispose;
  });

describe('ItemSearch: reusing earlier answers (#3359)', () => {
  it('reuses answers, keyed by the options the fetch reads', () => {
    const dispose = mount(false);
    expect(combobox?.reuseKey?.()).toContain('"storeId":"store"');
    expect(combobox?.remember).toBe(true);
    dispose();
  });

  it('asks again once a line is added: the items left out are in the key', () => {
    const [excluded, setExcluded] = createSignal<string[]>([]);
    // eslint-disable-next-line solid/reactivity -- read through the prop getter
    const dispose = mount(false, excluded);
    const before = combobox?.reuseKey?.();
    setExcluded(['item-1']);
    expect(combobox?.reuseKey?.()).not.toBe(before);
    dispose();
  });

  it('remembers nothing while it shows "already on the document" badges, but still keys its requests', () => {
    const dispose = mount(true);
    expect(combobox?.remember).toBe(false);
    expect(combobox?.reuseKey?.()).toContain('"storeId":"store"');
    dispose();
  });
});
