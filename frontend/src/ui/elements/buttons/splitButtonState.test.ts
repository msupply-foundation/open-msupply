import { describe, expect, it } from 'vitest';
import { splitButtonState } from './splitButtonState';

// A split button's halves when something is withheld
// (spec/ui-standards/components.md, the split button; validation.md §
// permission gating; kdd/disabled-reason).

const REASON = "You don't have permission to create outbound shipments";

describe('a disabled option, while selected', () => {
  const state = splitButtonState(
    {},
    { disabled: true, disabledReason: REASON }
  );

  it('disables the main half, which gives the option’s reason', () => {
    expect(state.mainInert).toBe(true);
    expect(state.reason).toBe(REASON);
  });

  it('leaves the caret open, so another option can be picked', () => {
    expect(state.caretInert).toBe(false);
  });
});

describe('an enabled option picked instead', () => {
  it('enables the main half, with no reason', () => {
    expect(splitButtonState({}, {})).toEqual({
      caretInert: false,
      mainInert: false,
      reason: undefined,
    });
  });

  it('ignores a reason on an option that is not disabled', () => {
    expect(splitButtonState({}, { disabledReason: REASON })).toEqual({
      caretInert: false,
      mainInert: false,
      reason: undefined,
    });
  });
});

describe('the control itself', () => {
  it('closes both halves with its own reason, which wins', () => {
    expect(
      splitButtonState(
        { disabled: true, disabledReason: 'Control reason' },
        { disabled: true, disabledReason: REASON }
      )
    ).toEqual({ caretInert: true, mainInert: true, reason: 'Control reason' });
  });

  it('ignores its reason while not disabled', () => {
    expect(splitButtonState({ disabledReason: 'Control reason' }, {})).toEqual({
      caretInert: false,
      mainInert: false,
      reason: undefined,
    });
  });

  it('gives no reason while busy', () => {
    expect(
      splitButtonState(
        { disabled: true, loading: true, disabledReason: 'Control reason' },
        undefined
      ).reason
    ).toBeUndefined();
  });

  it('treats an empty reason as none', () => {
    expect(
      splitButtonState({}, { disabled: true, disabledReason: '' }).reason
    ).toBeUndefined();
  });
});
