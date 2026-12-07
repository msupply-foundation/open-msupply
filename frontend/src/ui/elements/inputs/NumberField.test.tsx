import { createRoot, getOwner, runWithOwner, type Owner } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The component's event wiring around the pure state machine
 * (numberFieldLogic.test.ts): what a rejected keystroke does to the
 * selection, and the warning a typed fraction raises in an integer field
 * (open-msupply-internal#1169). TextField is a stand-in that records its
 * props, and the input is a plain object with the properties the handlers
 * read, so this runs without a DOM.
 */

type FieldProps = {
  value: string;
  warning?: string;
  warningTestId?: string;
  onBeforeInput: (e: unknown) => void;
  onInput: (e: unknown) => void;
  onFocus: (e: unknown) => void;
  onBlur: (e: unknown) => void;
};
const field = vi.hoisted(() => ({
  props: undefined as FieldProps | undefined,
  inTableCell: false,
}));

vi.mock('./TextField', () => ({
  TextField: (p: FieldProps) => {
    field.props = p;
    return null;
  },
}));
vi.mock('../table/inTableCell', () => ({
  useInTableCell: () => field.inTableCell,
}));
vi.mock('../../../intl/intl', () => ({
  locale: () => 'en',
  t: (key: string, options?: { value?: string }) =>
    `${key}(${options?.value ?? ''})`,
}));

import { NumberField, type NumberFieldProps } from './NumberField';

/** The input the handlers act on: its text and selection. */
const input = (value: string, start = value.length, end = start) => {
  const el = {
    value,
    selectionStart: start,
    selectionEnd: end,
    setSelectionRange: (s: number, e: number) => {
      el.selectionStart = s;
      el.selectionEnd = e;
    },
    select: () => el.setSelectionRange(0, el.value.length),
  };
  return el;
};
type Input = ReturnType<typeof input>;

let dispose: (() => void) | undefined;
let owner: Owner | null = null;
afterEach(() => {
  dispose?.();
  field.inTableCell = false;
});

const render = (props: Omit<NumberFieldProps, 'label'> = {}): FieldProps => {
  createRoot(d => {
    dispose = d;
    owner = getOwner();
    NumberField({ label: 'Quantity', ...props });
  });
  return field.props!;
};

// A prop the field computes in JSX (a ternary) is a memo made on first read,
// so it's read inside the field's root, as the real TextField reads it.
const read = <K extends keyof FieldProps>(p: FieldProps, key: K) =>
  runWithOwner(owner, () => p[key]);

/**
 * One keystroke as a browser delivers it: beforeinput with the selection
 * still in place, then input once the key has replaced the selection.
 */
const type = (p: FieldProps, el: Input, key: string) => {
  p.onBeforeInput({ currentTarget: el });
  const start = el.selectionStart;
  el.value = el.value.slice(0, start) + key + el.value.slice(el.selectionEnd);
  el.setSelectionRange(start + key.length, start + key.length);
  p.onInput({ currentTarget: el });
};

describe('a rejected keystroke', () => {
  it('puts the selection back, so select-all then "-3" reads 3, not 03', () => {
    const p = render({ value: 12 });
    const el = input('12');
    p.onFocus({ currentTarget: el });
    el.value = read(p, 'value') ?? '';
    el.select();
    type(p, el, '-');
    expect(el.value).toBe('12');
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, 2]);
    type(p, el, '3');
    expect(read(p, 'value')).toBe('3');
  });
});

describe('a fraction typed into an integer field', () => {
  it('says what it will be saved as, under its own test id', () => {
    const onChange = vi.fn();
    const p = render({ value: undefined, onChange });
    const el = input('');
    p.onFocus({ currentTarget: el });
    for (const key of '1.2') type(p, el, key);
    expect(read(p, 'value')).toBe('1.2');
    expect(onChange).toHaveBeenLastCalledWith(1);
    expect(read(p, 'warning')).toBe('warning.number-whole-rounded(1)');
    expect(read(p, 'warningTestId')).toBe('number-field-rounded-warning');
  });

  it('gives the parent its own warning back once the text is whole again', () => {
    const p = render({
      value: undefined,
      warning: 'Same as the system',
      warningTestId: 'parent-warning',
    });
    const el = input('');
    p.onFocus({ currentTarget: el });
    for (const key of '1.2') type(p, el, key);
    p.onBlur({ currentTarget: el });
    expect(read(p, 'value')).toBe('1');
    expect(read(p, 'warning')).toBe('Same as the system');
    expect(read(p, 'warningTestId')).toBe('parent-warning');
  });

  it('raises no warning in a field that takes decimals', () => {
    const p = render({ value: undefined, decimalLimit: 2 });
    const el = input('');
    p.onFocus({ currentTarget: el });
    for (const key of '1.2') type(p, el, key);
    expect(read(p, 'value')).toBe('1.2');
    expect(read(p, 'warning')).toBeUndefined();
  });

  it('leaves it to a table cell parent that hears the rounding (onClamped)', () => {
    field.inTableCell = true;
    const onClamped = vi.fn();
    const p = render({ value: undefined, onClamped });
    const el = input('');
    p.onFocus({ currentTarget: el });
    for (const key of '1.2') type(p, el, key);
    expect(onClamped).toHaveBeenLastCalledWith(1.2, 1);
    expect(read(p, 'warning')).toBeUndefined();
  });

  // "1.0" stands in for es "1,000": saved as 1 with nothing rounded, so
  // onClamped never fires and the parent has nothing to show.
  it('says so itself in a table cell when the parent hears nothing', () => {
    field.inTableCell = true;
    const onClamped = vi.fn();
    const p = render({ value: undefined, onClamped });
    const el = input('');
    p.onFocus({ currentTarget: el });
    for (const key of '1.0') type(p, el, key);
    expect(onClamped).not.toHaveBeenCalled();
    expect(read(p, 'warning')).toBe('warning.number-whole-rounded(1)');
  });
});
