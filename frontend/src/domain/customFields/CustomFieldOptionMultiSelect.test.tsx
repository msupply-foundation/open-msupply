import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OrderedOption, CustomFieldDef } from './parse';

/*
 * A stored id no option matches (spec/ui-standards/custom-fields › option
 * fields) is listed as a ticked "Unknown" tag: kept through an unrelated edit,
 * dropped when unticked. MultiSelect (Kobalte) needs a real DOM, which this
 * suite runs without, so it is replaced by a stub that captures its props —
 * what it is handed and what its onChange does with a new selection is the
 * wrapper's half of the contract.
 */
let captured:
  | {
      items: OrderedOption[];
      selectedItems: OrderedOption[];
      onChange: (items: OrderedOption[]) => void;
    }
  | undefined;
vi.mock('../../ui/elements/selectors/MultiSelect', () => ({
  MultiSelect: (props: NonNullable<typeof captured>) => {
    captured = props;
    return '';
  },
}));

import { CustomFieldOptionMultiSelect } from './CustomFieldOptionMultiSelect';

const def = {
  id: 'cf',
  key: 'k',
  name: 'Field',
  valueType: 'MULTI_OPTION',
  kind: 'STANDARD',
  displayMode: 'VISIBLE',
  options: [
    {
      id: 'live',
      key: 'live',
      name: 'Live',
      parentOptionId: null,
      deletedDatetime: null,
    },
  ],
} as CustomFieldDef;

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  captured = undefined;
});

const mount = (value: string[]) => {
  const onChange = vi.fn();
  createRoot(d => {
    dispose = d;
    return (
      <CustomFieldOptionMultiSelect
        def={def}
        value={value}
        onChange={onChange}
      />
    );
  });
  if (!captured) throw new Error('MultiSelect not rendered');
  return { picker: captured, onChange };
};

describe('CustomFieldOptionMultiSelect: a stored id no option matches', () => {
  it('shows it as a ticked Unknown tag', () => {
    const { picker } = mount(['never-synced']);
    expect(picker.selectedItems.map(o => [o.option.id, o.option.name])).toEqual(
      [['never-synced', 'label.unknown']]
    );
  });

  it('keeps it when another option is ticked', () => {
    const { picker, onChange } = mount(['never-synced']);
    const live = picker.items.find(o => o.option.id === 'live');
    if (!live) throw new Error('live option not listed');
    picker.onChange([...picker.selectedItems, live]);
    expect(onChange).toHaveBeenCalledWith(['live', 'never-synced']);
  });

  it('drops it when its tag is removed', () => {
    const { picker, onChange } = mount(['live', 'never-synced']);
    picker.onChange(
      picker.selectedItems.filter(o => o.option.id !== 'never-synced')
    );
    expect(onChange).toHaveBeenCalledWith(['live']);
  });
});
