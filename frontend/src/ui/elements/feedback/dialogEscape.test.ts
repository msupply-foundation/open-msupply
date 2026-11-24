import { describe, expect, it } from 'vitest';
import { escapeClosesDialog, type EscapeState } from './dialogEscape';

// Escape on an open, dismissable dialog that the UA left open and nothing
// inside claimed.
const unclaimed: EscapeState = {
  dismissable: undefined,
  composing: false,
  claimed: false,
  elementOpen: true,
  ownerOpen: true,
};

describe('escapeClosesDialog', () => {
  it('closes a dialog the UA left open after an unclaimed Escape', () => {
    expect(escapeClosesDialog(unclaimed)).toBe(true);
    expect(escapeClosesDialog({ ...unclaimed, dismissable: true })).toBe(true);
  });

  it('never closes a blocking dialog', () => {
    expect(escapeClosesDialog({ ...unclaimed, dismissable: false })).toBe(
      false
    );
  });

  it('leaves the dialog open when something inside claimed the key', () => {
    // An open picker closing its list.
    expect(escapeClosesDialog({ ...unclaimed, claimed: true })).toBe(false);
  });

  it('does nothing mid-IME-composition', () => {
    expect(escapeClosesDialog({ ...unclaimed, composing: true })).toBe(false);
  });

  it('does nothing once the UA or the owner has closed it', () => {
    expect(escapeClosesDialog({ ...unclaimed, elementOpen: false })).toBe(
      false
    );
    expect(escapeClosesDialog({ ...unclaimed, ownerOpen: false })).toBe(false);
  });
});
