import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The zone's status line: a long upload says what it's doing, and a screen
 * reader hears it. A live region is only followed if it exists before its
 * text changes, so the line stays mounted and only its text swaps.
 *
 * The suite runs without a DOM (vitest.workspace.ts): the zone renders into
 * ui/utils/fakeDom, imported first.
 */
import '../../utils/fakeDom';
import { FakeElement } from '../../utils/fakeDom';

vi.mock('../../../intl', () => ({ t: (key: string) => key }));
// Sets an inline style the fake DOM can't take; its role isn't under test.
vi.mock('../feedback/Spinner', () => ({ Spinner: () => '' }));

import { UploadZone } from './UploadZone';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const mount = (status?: string) => {
  const [loading, setLoading] = createSignal(false);
  const root = createRoot(d => {
    dispose = d;
    return <UploadZone loading={loading()} status={status} />;
  }) as unknown as FakeElement;
  const line = () =>
    root
      .all()
      .find(el => el.tagName === 'p' && el.getAttribute('role') === 'status');
  return { line, setLoading };
};

describe('UploadZone status', () => {
  it('swaps the invitation for the status in the same live region while loading', () => {
    const { line, setLoading } = mount('Checking the file');
    const before = line();
    expect(before?.getAttribute('aria-live')).toBe('polite');
    expect(before?.textContent).toBe('messages.upload-invite');

    setLoading(true);
    expect(line()).toBe(before);
    expect(line()?.textContent).toBe('Checking the file');

    setLoading(false);
    expect(line()?.textContent).toBe('messages.upload-invite');
  });

  it('keeps the invitation while loading without a status, so announces nothing', () => {
    const { line, setLoading } = mount();
    setLoading(true);
    expect(line()?.textContent).toBe('messages.upload-invite');
  });
});
