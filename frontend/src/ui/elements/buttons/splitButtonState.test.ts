import { describe, expect, it } from 'vitest';
import {
  needsReasonMark,
  optionPickable,
  optionReason,
  splitButtonState,
} from './splitButtonState';

// A split button's halves and options when something is withheld
// (spec/ui-standards/components.md, the split button; validation.md §
// permission gating).

const REASON = "You don't have permission to create outbound shipments";

describe('an option with its own reason, while selected', () => {
  const state = splitButtonState({}, { disabledReason: REASON });

  it('disables the main half, with the reason beside it', () => {
    expect(state.mainInert).toBe(true);
    expect(state.reason).toBe(REASON);
  });

  it('leaves the caret open, so another option can be picked', () => {
    expect(state.caretInert).toBe(false);
  });
});

describe('another option picked instead', () => {
  it('enables the main half, with no reason', () => {
    expect(splitButtonState({}, {})).toEqual({
      caretInert: false,
      mainInert: false,
      reason: undefined,
    });
  });
});

describe('the option in the menu', () => {
  it("can't be picked while it has a reason, and shows it as text", () => {
    const option = { disabledReason: REASON };
    expect(optionPickable(option)).toBe(false);
    expect(optionReason(option)).toBe(REASON);
  });

  it('shows the title of an option disabled without a reason', () => {
    const option = { disabled: true, title: 'Not at this status' };
    expect(optionPickable(option)).toBe(false);
    expect(optionReason(option)).toBe('Not at this status');
  });

  it('can be picked, with no text, when nothing withholds it', () => {
    expect(optionPickable({ title: 'Hover text' })).toBe(true);
    expect(optionReason({ title: 'Hover text' })).toBeUndefined();
  });

  it('treats an empty reason as no reason', () => {
    expect(optionPickable({ disabledReason: '' })).toBe(true);
    expect(splitButtonState({}, { disabledReason: '' }).mainInert).toBe(false);
    expect(optionReason({ disabledReason: '' })).toBeUndefined();
    // A disabled option still shows its title when its reason is empty.
    expect(
      optionReason({ disabledReason: '', disabled: true, title: 'Hover text' })
    ).toBe('Hover text');
  });
});

describe('the info mark beside the control', () => {
  it('is set up when the control has a reason, even an undefined one', () => {
    expect(needsReasonMark({ disabledReason: undefined }, [])).toBe(true);
  });

  it('is set up when only an option has a reason', () => {
    expect(needsReasonMark({}, [{}, { disabledReason: 'Not allowed' }])).toBe(
      true
    );
    expect(needsReasonMark({}, [{ disabledReason: undefined }])).toBe(true);
  });

  it('is left out when neither the control nor any option has a reason', () => {
    expect(needsReasonMark({}, [{ disabled: true, title: 'Hover' }])).toBe(
      false
    );
  });
});

describe("the control's own reason", () => {
  it('closes both halves and wins over the option reason', () => {
    expect(
      splitButtonState(
        { disabledReason: 'Control reason' },
        { disabledReason: REASON }
      )
    ).toEqual({ caretInert: true, mainInert: true, reason: 'Control reason' });
  });

  it('is the only reason shown while the control is disabled', () => {
    expect(
      splitButtonState({ disabled: true }, { disabledReason: REASON })
    ).toEqual({ caretInert: true, mainInert: true, reason: undefined });
  });

  it('closes both halves while busy, with no reason', () => {
    expect(splitButtonState({ loading: true }, {})).toEqual({
      caretInert: true,
      mainInert: true,
      reason: undefined,
    });
  });
});
