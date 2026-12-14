import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * Reusing an earlier answer (spec/ui-standards/inputs.md › Server-bound input,
 * #3359) is safe only while everything the fetch reads is in the reuse key.
 * The "already on the document" badges come from a probe that rides the
 * fetch and reads the caller's lines, which a draft can change without a
 * save, so an item search showing them doesn't reuse answers.
 *
 * AsyncCombobox is stubbed to capture what ItemSearch hands it.
 */
type ComboboxProps = { reuseKey?: () => string };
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

const mount = (withBadges: boolean) =>
  createRoot(dispose => {
    ItemSearch({
      label: 'Item',
      storeId: 'store',
      onSelect: () => {},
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
    dispose();
  });

  it('reuses nothing while it shows "already on the document" badges', () => {
    const dispose = mount(true);
    expect(combobox?.reuseKey).toBeUndefined();
    dispose();
  });
});
