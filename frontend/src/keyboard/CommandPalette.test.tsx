import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PaletteEntry } from '../ui/elements/keyboard/CommandPaletteView';
import { createAction, registeredActions } from '../ui/utils/keyActions';
import { CommandPalette } from './CommandPalette';

/*
 * Which registered actions the palette lists, and how (spec/keyboard KB-P3,
 * KB-P6). The view is a stand-in that records the entries it is handed, so
 * this runs without a DOM; the view's own rendering of an unavailable row is
 * the showcase's and the e2e suite's.
 */

let entries: readonly PaletteEntry[] = [];

vi.mock('../ui/elements/keyboard/CommandPaletteView', () => ({
  CommandPaletteView: (p: { entries: readonly PaletteEntry[] }) => {
    entries = p.entries;
    return null;
  },
}));

const openPalette = () =>
  createRoot(dispose => {
    CommandPalette({ open: true, onClose: () => {} });
    dispose();
  });

afterEach(() => {
  for (const action of registeredActions()) action.dispose();
  entries = [];
});

describe('an action withheld for want of a permission (KB-P6)', () => {
  it('is listed with its reason (OMS-REG-KBD-01.32)', () => {
    createAction({
      name: () => 'New patient',
      run: () => {},
      disabledReason: () => "You don't have permission to create patients",
    });

    openPalette();

    expect(entries).toHaveLength(1);
    expect(entries[0]?.name).toBe('New patient');
    expect(entries[0]?.disabledReason).toBe(
      "You don't have permission to create patients"
    );
  });

  it('is listed as an ordinary entry once the reason clears', () => {
    createAction({
      name: () => 'New patient',
      run: () => {},
      // An empty string withholds nothing, as on Button.
      disabledReason: () => '',
    });

    openPalette();

    expect(entries).toHaveLength(1);
    expect(entries[0]?.disabledReason).toBeUndefined();
  });

  it('is still left out while `disabled` — not available here at all (KB-R1)', () => {
    createAction({
      name: () => 'New patient',
      run: () => {},
      disabled: () => true,
      disabledReason: () => "You don't have permission to create patients",
    });

    openPalette();

    expect(entries).toHaveLength(0);
  });
});
