import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid loads.
import '../../utils/fakeDom';
import { FakeElement, press } from '../../utils/fakeDom';
import { SyncStatus } from './SyncStatus';

/*
 * The bottom bar's sync line (spec/chrome § sync status). For a user who can
 * start a sync, a click syncs, and is a no-op while a run is in flight. For
 * one who can't (a non-admin on a central server, issue #3352), a click opens
 * the sync modal, mid-run too, and the line is named for that.
 */
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const render = (props: { syncing?: boolean; opensDetails?: boolean }) => {
  const onSync = vi.fn();
  const onDetails = vi.fn();
  const root = createRoot(d => {
    dispose = d;
    return (
      <SyncStatus
        label="Synced"
        tone="neutral"
        syncing={props.syncing}
        opensDetails={props.opensDetails}
        onSync={onSync}
        onDetails={onDetails}
      />
    );
  }) as unknown as FakeElement;
  const line = root
    .all()
    .find(el => el.getAttribute('data-testid') === 'footer-sync-now');
  if (!line) throw new Error('no footer-sync-now');
  return { line, onSync, onDetails };
};

describe('SyncStatus line', () => {
  it('syncs on click for a user who can sync, and not mid-run', () => {
    const idle = render({});
    press(idle.line);
    expect(idle.onSync).toHaveBeenCalledOnce();
    expect(idle.onDetails).not.toHaveBeenCalled();
    expect(idle.line.textContent).toContain('button.sync-now');
    dispose?.();

    const busy = render({ syncing: true });
    press(busy.line);
    expect(busy.onSync).not.toHaveBeenCalled();
    expect(busy.line.getAttribute('aria-disabled')).toBe('true');
  });

  // OMS-REG-FTR-03.30
  it('opens the sync modal for a user who can’t sync, even mid-run', () => {
    for (const syncing of [false, true]) {
      const { line, onSync, onDetails } = render({
        syncing,
        opensDetails: true,
      });
      press(line);
      expect(onDetails).toHaveBeenCalledOnce();
      expect(onSync).not.toHaveBeenCalled();
      expect(line.getAttribute('aria-disabled')).toBeNull();
      expect(line.textContent).toContain('button.sync-details');
      expect(line.textContent).not.toContain('button.sync-now');
      dispose?.();
      dispose = undefined;
    }
  });
});
