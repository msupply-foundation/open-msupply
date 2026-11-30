import { describe, expect, it, vi } from 'vitest';
import { runPaletteEntry } from './paletteRun';

/*
 * What Enter or a click on a palette row does (spec/keyboard KB-P5, KB-P6).
 * The view calls runPaletteEntry for both, so these cover both.
 */
describe('running a palette row', () => {
  it('runs nothing and leaves the palette open for an unavailable row (OMS-REG-KBD-01.33)', () => {
    const run = vi.fn();
    const onClose = vi.fn();

    runPaletteEntry(
      { disabledReason: "You don't have permission to create patients", run },
      onClose
    );

    expect(run).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes the palette, then runs, for an available row (KB-P5)', () => {
    const calls: string[] = [];

    runPaletteEntry({ run: () => calls.push('run') }, () =>
      calls.push('close')
    );

    expect(calls).toEqual(['close', 'run']);
  });

  it('treats an empty reason as available, as Button does', () => {
    const run = vi.fn();

    runPaletteEntry({ disabledReason: '', run }, () => {});

    expect(run).toHaveBeenCalledOnce();
  });

  it('does nothing when no row is highlighted (no match)', () => {
    const onClose = vi.fn();

    runPaletteEntry(undefined, onClose);

    expect(onClose).not.toHaveBeenCalled();
  });
});
