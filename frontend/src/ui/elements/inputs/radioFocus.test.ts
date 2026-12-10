import { describe, expect, it } from 'vitest';
import { radioFocusIndex } from './radioFocus';

const options = [{ value: 'a' }, { value: 'b' }, { value: 'c' }];

describe('radioFocusIndex', () => {
  it('binds the checked radio', () => {
    expect(radioFocusIndex(options, 'b')).toBe(1);
  });

  it('binds the first radio while nothing is checked', () => {
    expect(radioFocusIndex(options, undefined)).toBe(0);
    expect(radioFocusIndex(options, 'not-an-option')).toBe(0);
  });

  it('skips disabled radios when nothing is checked', () => {
    expect(
      radioFocusIndex(
        [{ value: 'a', disabled: true }, ...options.slice(1)],
        undefined
      )
    ).toBe(1);
  });

  it('falls back to the first enabled radio when the checked one is disabled', () => {
    expect(
      radioFocusIndex(
        [options[0], { value: 'b', disabled: true }, options[2]],
        'b'
      )
    ).toBe(0);
  });

  it('binds nothing when the whole group, or every radio, is disabled', () => {
    expect(radioFocusIndex(options, 'b', true)).toBe(-1);
    expect(
      radioFocusIndex(
        options.map(o => ({ ...o, disabled: true })),
        'b'
      )
    ).toBe(-1);
  });
});
