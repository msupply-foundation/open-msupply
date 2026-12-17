import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * No DOM here: fakeDom is imported first, so it's installed before Solid
 * registers its delegated listeners. The calendar and time segments are
 * stubbed; the time stub records the value it's given.
 */
import '../../utils/fakeDom';
import {
  fakeDocument,
  fire,
  press,
  type FakeElement,
} from '../../utils/fakeDom';

type TimeValue = { hour?: number; minute?: number };
const time = vi.hoisted(() => ({
  props: undefined as
    { value?: TimeValue; onChange?: (t: TimeValue | null) => void } | undefined,
}));

vi.mock('../../icons', () => ({
  AlertTriangleIcon: () => '',
  CalendarIcon: () => '',
  CloseIcon: () => '',
}));
vi.mock('../feedback/Popover', () => ({ Popover: () => '' }));
vi.mock('./DatePickerPanel', () => ({ DatePickerPanel: () => '' }));
vi.mock('@kobalte/core/time-field', () => ({
  TimeField: Object.assign(
    (p: { value?: { hour?: number; minute?: number } }) => {
      time.props = p;
      return '';
    },
    { Input: () => '', Segment: () => '' }
  ),
}));

import { DateField, type DateFieldProps } from './DateField';
import { DateTimeField, type DateTimeFieldProps } from './DateTimeField';
import { setLocale } from '../../../intl';
import {
  DialogConfirmContext,
  type DialogConfirmSlots,
} from '../feedback/dialogConfirm';

let dispose: (() => void) | undefined;
beforeEach(() => {
  fakeDocument.activeElement = null;
  time.props = undefined;
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const parts = (root: FakeElement, testId: string) => ({
  input: () => {
    const found = root
      .all()
      .find(el => el.getAttribute('data-testid') === testId);
    if (!found) throw new Error(`no ${testId}`);
    return found;
  },
  clear: () =>
    root.all().find(el => el.getAttribute('data-testid') === `${testId}-clear`),
  text: () => root.textContent,
});

/**
 * The parent echoes each change back unless `echo` is false. `refuse(message)`
 * sets `error`, as a parent does when a save fails.
 */
const mountDate = (
  props: Partial<DateFieldProps> = {},
  { echo = true }: { echo?: boolean } = {}
) => {
  const onChange = vi.fn();
  const [value, setValue] = createSignal<string | null | undefined>(
    'value' in props ? props.value : '2027-03-01'
  );
  const [error, setError] = createSignal<string>();
  const root = createRoot(d => {
    dispose = d;
    return (
      <DateField
        label="Date of birth"
        testId="dob"
        {...props}
        value={value()}
        error={error()}
        onChange={v => {
          onChange(v);
          if (echo) setValue(v);
        }}
      />
    );
  }) as unknown as FakeElement;
  return { ...parts(root, 'dob'), onChange, refuse: setError };
};

const mountDateTime = (
  props: Partial<DateTimeFieldProps> = {},
  { echo = true }: { echo?: boolean } = {}
) => {
  const onChange = vi.fn();
  const [value, setValue] = createSignal<string | null | undefined>(
    'value' in props ? props.value : '2026-07-17T08:30:00.000Z'
  );
  const [error, setError] = createSignal<string>();
  const root = createRoot(d => {
    dispose = d;
    return (
      <DateTimeField
        label="To date/time"
        testId="to"
        {...props}
        value={value()}
        error={error()}
        onChange={v => {
          onChange(v);
          if (echo) setValue(v);
        }}
      />
    );
  }) as unknown as FakeElement;
  return { ...parts(root, 'to'), onChange, refuse: setError };
};

/** Type into the field without entering it. */
const type = (input: FakeElement, text: string) => {
  input.focus();
  input.value = text;
  fire(input, 'input');
};

describe('OMS-REG-DIS-02.65 — a date field clears with a button', () => {
  it('clicking ✕ sends null once, empties the field and keeps focus in it', () => {
    const { input, clear, onChange } = mountDate();
    expect(input().value).toBe('01/03/2027');
    // No catalog loads here, so the key shows.
    expect(clear()?.getAttribute('aria-label')).toBe('label.clear-field');

    press(clear()!);

    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith(null);
    expect(input().value).toBe('');
    expect(fakeDocument.activeElement).toBe(input());
    expect(clear()).toBeUndefined();
  });

  it('a required field has no ✕', () => {
    const { clear } = mountDate({ required: true });
    expect(clear()).toBeUndefined();
  });

  it('a field that can be moved but not emptied has no ✕ and is not required', () => {
    const { input, clear, onChange } = mountDate({ clearable: false });
    expect(clear()).toBeUndefined();
    expect(input().getAttribute('required')).toBeNull();
    type(input(), '');
    input().blur();
    expect(input().value).toBe('01/03/2027');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a disabled field has no ✕', () => {
    const { clear } = mountDate({ disabled: true });
    expect(clear()).toBeUndefined();
  });

  it('an empty field has no ✕ until something is typed', () => {
    const { input, clear } = mountDate({ value: null });
    expect(clear()).toBeUndefined();
    type(input(), '0');
    expect(clear()).toBeDefined();
  });
});

describe('OMS-FUN-PO-04.45 — a clear is one change', () => {
  it('leaving the field after a clear sends nothing more', () => {
    const { input, clear, onChange } = mountDate();
    press(clear()!);
    input().blur();
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('a day typed but not entered is dropped by the clear, not sent first', () => {
    const { input, clear, onChange } = mountDate();
    type(input(), '15/04/2027');
    press(clear()!);
    input().blur();
    expect(onChange.mock.calls).toEqual([[null]]);
  });

  it('a parent that does not echo the value still hears the clear', () => {
    const { input, clear, onChange } = mountDate(
      { value: null },
      { echo: false }
    );
    type(input(), '15/04/2027');
    input().blur();
    press(clear()!);
    expect(onChange.mock.calls).toEqual([['2027-04-15'], [null]]);
  });

  it('a day typed into an empty field, then cleared, sends nothing', () => {
    const { input, clear, onChange } = mountDate({ value: null });
    type(input(), '15/04/2027');
    press(clear()!);
    input().blur();
    expect(input().value).toBe('');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('leaving a field that was not typed in sends nothing', () => {
    const { input, onChange } = mountDate();
    input().focus();
    fire(input(), 'keydown', { key: 'Enter' });
    input().blur();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('OMS-FUN-PO-04.46 — a refused save can be tried again', () => {
  it('entering the same day again sends it again', () => {
    const { input, onChange } = mountDate({}, { echo: false });
    type(input(), '15/04/2027');
    input().blur();
    type(input(), '15/04/2027');
    input().blur();
    expect(onChange.mock.calls).toEqual([['2027-04-15'], ['2027-04-15']]);
  });

  it('a refused clear puts the date and its ✕ back, and clears again', () => {
    const { input, clear, onChange, refuse } = mountDate({}, { echo: false });
    press(clear()!);
    expect(input().value).toBe('');
    refuse('Not saved');
    expect(input().value).toBe('01/03/2027');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    press(clear()!);
    expect(onChange.mock.calls).toEqual([[null], [null]]);
  });

  it('a refused typed day goes back to the saved one', () => {
    const { input, refuse } = mountDate({}, { echo: false });
    type(input(), '15/04/2027');
    input().blur();
    refuse('Not saved');
    expect(input().value).toBe('01/03/2027');
  });

  it('a date and time: the same date entered again sends again', () => {
    const { input, onChange } = mountDateTime({}, { echo: false });
    type(input(), '20/07/2026');
    input().blur();
    type(input(), '20/07/2026');
    input().blur();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1]).toEqual(onChange.mock.calls[0]);
  });

  it('a date and time: a refused clear puts the date and time back', () => {
    const { input, clear, onChange, refuse } = mountDateTime(
      {},
      { echo: false }
    );
    const shown = input().value;
    press(clear()!);
    refuse('Not saved');
    expect(input().value).toBe(shown);
    expect(time.props?.value?.hour).toBeDefined();
    press(clear()!);
    expect(onChange.mock.calls).toEqual([[null], [null]]);
  });
});

describe('OMS-REG-CAT-04.49 — a date and time clears with a button', () => {
  it('clicking ✕ sends null once and empties the date and the time', () => {
    const { input, clear, onChange } = mountDateTime();
    expect(input().value).not.toBe('');
    expect(time.props?.value?.hour).toBeDefined();

    press(clear()!);

    expect(onChange.mock.calls).toEqual([[null]]);
    expect(input().value).toBe('');
    expect(time.props?.value?.hour).toBeUndefined();
    expect(time.props?.value?.minute).toBeUndefined();
    expect(fakeDocument.activeElement).toBe(input());
  });

  it('a required field has no ✕', () => {
    const { clear } = mountDateTime({ required: true });
    expect(clear()).toBeUndefined();
  });

  it('leaving the field after a clear sends nothing more', () => {
    const { input, clear, onChange } = mountDateTime();
    press(clear()!);
    input().blur();
    expect(onChange).toHaveBeenCalledOnce();
  });
});

describe('OMS-REG-CAT-04.50 — a range end with only a date runs to the end of that day', () => {
  const local = (h: number, m: number, s = 0, ms = 0) =>
    new Date(2026, 10, 27, h, m, s, ms).toISOString();

  it('a To given only a date sends the last instant of the day and shows 23:59', () => {
    const { input, onChange } = mountDateTime({ value: null, rangeEnd: true });
    type(input(), '27/11/2026');
    input().blur();
    expect(onChange.mock.calls).toEqual([[local(23, 59, 59, 999)]]);
    expect(time.props?.value).toEqual({ hour: 23, minute: 59 });
  });

  it('a To time typed by hand is kept to the end of that minute', () => {
    const { input, onChange } = mountDateTime({ value: null, rangeEnd: true });
    type(input(), '27/11/2026');
    input().blur();
    time.props?.onChange?.({ hour: 14, minute: 30 });
    expect(onChange).toHaveBeenLastCalledWith(local(14, 30, 59, 999));
  });

  it('a From given only a date starts at midnight', () => {
    const { input, onChange } = mountDateTime({ value: null });
    type(input(), '27/11/2026');
    input().blur();
    expect(onChange.mock.calls).toEqual([[local(0, 0)]]);
  });
});

// #1327: a Dari keyboard types extended-Arabic digits. The field used to throw
// the typed date away on leaving it, as if it were gibberish. Dari writes a
// short date year first (`۲۰۲۷/۰۶/۱۰`).
describe('OMS-REG-I18N-01.42 — a date typed in the locale’s own digits commits', () => {
  beforeEach(() => setLocale('prs'));
  afterEach(() => setLocale('en'));

  it('a date field sends the date typed in extended-Arabic digits', () => {
    const { input, onChange } = mountDate({ value: null });
    type(input(), '۲۰۲۷/۰۶/۱۰');
    input().blur();
    expect(onChange.mock.calls).toEqual([['2027-06-10']]);
    expect(input().value).not.toBe('');
  });

  it('a date field takes Latin and extended-Arabic digits mixed', () => {
    const { input, onChange } = mountDate({ value: null });
    type(input(), '2027/۰۶/10');
    input().blur();
    expect(onChange.mock.calls).toEqual([['2027-06-10']]);
  });

  it('a date and time sends the day typed in extended-Arabic digits', () => {
    const { input, onChange } = mountDateTime({ value: null });
    type(input(), '۲۰۲۶/۱۱/۲۷');
    input().blur();
    expect(onChange.mock.calls).toEqual([
      [new Date(2026, 10, 27, 0, 0).toISOString()],
    ]);
  });
});

// #3253: a date typed without slashes was emptied with no message, and Enter
// then went on to create the stocktake without it.
describe('OMS-REG-INV-03.112 — a typed date is taken or refused, never dropped', () => {
  const enter = (input: FakeElement) =>
    fire(input, 'keydown', { key: 'Enter' });

  it('digits with no separators are read as the date', () => {
    const { input, onChange } = mountDate({ value: null });
    type(input(), '01012020');
    input().blur();
    type(input(), '311230');
    input().blur();
    expect(onChange.mock.calls).toEqual([['2020-01-01'], ['2030-12-31']]);
    expect(input().value).toBe('31/12/2030');
  });

  it('text it can’t read stays, with a message saying what to type', () => {
    const { input, onChange, text } = mountDate();
    type(input(), '0101202');
    input().blur();
    expect(onChange).not.toHaveBeenCalled();
    expect(input().value).toBe('0101202');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(text()).toContain('error.date-unreadable');
  });

  it('Enter on text it can’t read is kept from the form; a good date clears the message', () => {
    const { input, onChange, text } = mountDate({ value: null });
    type(input(), 'next week');
    expect(enter(input()).defaultPrevented).toBe(true);
    type(input(), '01012020');
    expect(enter(input()).defaultPrevented).toBe(false);
    expect(onChange.mock.calls).toEqual([['2020-01-01']]);
    expect(text()).not.toContain('error.date-unreadable');
  });

  it('a typed day outside the bounds stays, with a message naming the bound', () => {
    const { input, onChange, text } = mountDate({
      value: null,
      min: '2026-01-01',
      max: '2026-12-31',
    });
    type(input(), '31/12/2025');
    input().blur();
    expect(text()).toContain('error.date-before-min');
    type(input(), '01/01/2027');
    input().blur();
    expect(text()).toContain('error.date-after-max');
    expect(input().value).toBe('01/01/2027');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a date and time: a typed day outside the bounds stays, with a message naming the bound', () => {
    const { input, onChange, text } = mountDateTime({
      value: null,
      min: new Date(2026, 0, 1, 9, 0).toISOString(),
      max: new Date(2026, 11, 31, 17, 0).toISOString(),
    });
    type(input(), '31/12/2025');
    input().blur();
    expect(text()).toContain('error.date-before-min');
    type(input(), '01/01/2027');
    input().blur();
    expect(text()).toContain('error.date-after-max');
    expect(input().value).toBe('01/01/2027');
    type(input(), '31/12/2026');
    input().blur();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('error.date-after-max');
  });

  it('a date and time reads digits only, and keeps text it can’t read', () => {
    const { input, onChange, text } = mountDateTime({ value: null });
    type(input(), '27112026');
    input().blur();
    expect(onChange.mock.calls).toEqual([
      [new Date(2026, 10, 27, 0, 0).toISOString()],
    ]);
    type(input(), '2711');
    expect(enter(input()).defaultPrevented).toBe(true);
    expect(input().value).toBe('2711');
    expect(text()).toContain('error.date-unreadable');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('a date and time: a time set while the date is refused keeps the refusal, and goes with the date taken next', () => {
    const { input, onChange, text } = mountDateTime();
    type(input(), '2711');
    input().blur();
    time.props?.onChange?.({ hour: 14, minute: 30 });
    expect(onChange).not.toHaveBeenCalled();
    expect(input().value).toBe('2711');
    expect(text()).toContain('error.date-unreadable');
    type(input(), '27/11/2026');
    input().blur();
    expect(onChange.mock.calls).toEqual([
      [new Date(2026, 10, 27, 14, 30).toISOString()],
    ]);
  });
});

// #3253: clicking Create went ahead while the date box held text it refused.
describe('OMS-REG-INV-03.112 — a refused date withholds the window’s confirms', () => {
  const mountInDialog = (Field: 'date' | 'dateTime') => {
    const refusals = new Map<object, string>();
    const slots: DialogConfirmSlots = {
      claim: () => {},
      release: () => {},
      get: () => undefined,
      refuse: (entry, reason) => {
        if (reason === undefined) refusals.delete(entry);
        else refusals.set(entry, reason);
      },
      refusal: () => refusals.values().next().value,
    };
    const root = createRoot(d => {
      dispose = d;
      return (
        <div>
          <DialogConfirmContext.Provider value={slots}>
            {Field === 'date' ? (
              <DateField label="Expiring before" testId="dob" value={null} />
            ) : (
              <DateTimeField
                label="Expiring before"
                testId="dob"
                value={null}
              />
            )}
          </DialogConfirmContext.Provider>
        </div>
      );
    }) as unknown as FakeElement;
    return { ...parts(root, 'dob'), refusals };
  };

  for (const field of ['date', 'dateTime'] as const) {
    it(`${field}: reports text it refused, and withdraws it once a date is taken`, () => {
      const { input, refusals } = mountInDialog(field);
      type(input(), '0101202');
      input().blur();
      expect([...refusals.values()]).toEqual(['error.fix-field-first']);
      type(input(), '01012020');
      input().blur();
      expect(refusals.size).toBe(0);
    });

    it(`${field}: withdraws it when the field goes away`, () => {
      const { input, refusals } = mountInDialog(field);
      type(input(), 'soon');
      input().blur();
      expect(refusals.size).toBe(1);
      dispose?.();
      dispose = undefined;
      expect(refusals.size).toBe(0);
    });
  }
});
