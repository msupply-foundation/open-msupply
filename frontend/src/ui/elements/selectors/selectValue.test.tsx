// No DOM here: fakeDom is imported first, so it's installed before Solid loads.
import '../../utils/fakeDom';
import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kobalteValue } from './selectValue';

/*
 * A Select whose caller binds `value` shows what that value says, also when it
 * goes back to empty: Kobalte gets null ("nothing chosen"), never undefined,
 * which would turn it uncontrolled and leave the last pick showing (#3115: the
 * Laos patient type kept showing after the patient changed, and choosing it
 * again deselected it).
 *
 * No DOM harness here, so Kobalte's Root is a stand-in that records the value
 * Select hands it, read through the real Select's own props.
 */
const handed: { value?: () => unknown } = {};
vi.mock('@kobalte/core/select', () => {
  const Part = () => null;
  return {
    Root: (p: { value: unknown }) => {
      handed.value = () => p.value;
      return null;
    },
    Label: Part,
    Trigger: Part,
    Value: Part,
    Icon: Part,
    Description: Part,
    ErrorMessage: Part,
    Portal: Part,
    Content: Part,
    Listbox: Part,
    Item: Part,
    ItemLabel: Part,
    ItemIndicator: Part,
  };
});
vi.mock('../../../intl', () => ({ t: (key: string) => key }));

import { Select } from './Select';

const OPTIONS = [
  { value: 'outpatient', label: 'Outpatient' },
  { value: 'inpatient', label: 'Inpatient' },
];

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  delete handed.value;
});

describe('kobalteValue', () => {
  it('is the matching option', () => {
    expect(kobalteValue(OPTIONS, 'inpatient', true)).toBe(OPTIONS[1]);
  });

  it('is null (nothing chosen) for an empty bound value', () => {
    expect(kobalteValue(OPTIONS, undefined, true)).toBeNull();
  });

  it('is null for a value no option has', () => {
    expect(kobalteValue(OPTIONS, 'gone', true)).toBeNull();
    expect(kobalteValue(OPTIONS, 'gone', false)).toBeNull();
  });

  it('leaves a select with no bound value uncontrolled', () => {
    expect(kobalteValue(OPTIONS, undefined, false)).toBeUndefined();
  });
});

describe('Select value', () => {
  it('shows nothing chosen once the bound value goes back to empty', () => {
    const [chosen, setChosen] = createSignal<string | undefined>('inpatient');
    createRoot(d => {
      dispose = d;
      return <Select label="Patient type" options={OPTIONS} value={chosen()} />;
    });
    expect(handed.value?.()).toBe(OPTIONS[1]);

    // The patient changes and the visit resets its patient type
    setChosen(undefined);
    expect(handed.value?.()).toBeNull();
  });

  it('is null from the start when the bound value starts empty', () => {
    createRoot(d => {
      dispose = d;
      return (
        <Select label="Patient type" options={OPTIONS} value={undefined} />
      );
    });
    expect(handed.value?.()).toBeNull();
  });

  it('stays uncontrolled when no value is passed', () => {
    createRoot(d => {
      dispose = d;
      return <Select label="Patient type" options={OPTIONS} />;
    });
    expect(handed.value?.()).toBeUndefined();
  });
});
