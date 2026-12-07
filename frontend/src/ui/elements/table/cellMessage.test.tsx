import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid and
// the table helpers (which reach components that read `window`) load.
import '../../utils/fakeDom';
import type { FakeElement } from '../../utils/fakeDom';
import { CellMessage } from './tableHelpers';

/*
 * CellMessage — a cell's message in words beneath its value (#1782). The words
 * must be real text a sighted user reads (not an aria-label), and the element
 * must carry data-cell-message so a card's badge slot can drop it.
 */
let dispose: (() => void) | undefined;

afterEach(() => dispose?.());

const mount = (text: string): FakeElement =>
  createRoot(d => {
    dispose = d;
    return <CellMessage>{text}</CellMessage>;
  }) as unknown as FakeElement;

describe('CellMessage', () => {
  it('shows its message as text on screen', () => {
    const el = mount('A reason is required.');
    expect(el.textContent).toBe('A reason is required.');
    expect(el.getAttribute('aria-label')).toBeFalsy();
    expect(el.getAttribute('aria-hidden')).toBeFalsy();
  });

  it('is marked as a cell message so a card badge can drop it', () => {
    const el = mount('Above suggested');
    expect(el.hasAttribute('data-cell-message')).toBe(true);
  });
});
