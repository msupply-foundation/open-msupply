import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { SYNC_INDICATOR_REFRESH_MS } from '../../config';

// The sync cell leaves the session's first status read to the sync watch,
// which waits for the live channel (#3299): reading here as well sent the same
// request twice on every page load. Its own reads are the slow fallback, made
// only while the channel is down (spec/chrome/behaviours.md › sync status).

const store = vi.hoisted(() => ({ poll: vi.fn(), live: { value: false } }));
vi.mock('../../api/syncStore', () => ({
  syncStatus: () => undefined,
  pushQueueCount: () => undefined,
  liveConnected: () => store.live.value,
  pollSyncStatus: store.poll,
  syncPaused: () => false,
  maintenanceMode: () => false,
}));
vi.mock('../../api/serverInfo', () => ({ isCentralServer: () => false }));
vi.mock('../../store/storeContext', () => ({ storeContext: () => undefined }));
vi.mock('../../intl', () => ({
  localisedTimeAgo: () => '',
  t: (key: string) => key,
  tPlural: (key: string) => key,
}));
vi.mock('./syncTrigger', () => {
  const [triggerActive] = createSignal(false);
  return { syncNow: vi.fn(), triggerActive };
});

beforeEach(() => {
  vi.useFakeTimers();
  store.poll.mockClear();
  store.live.value = false;
});
afterEach(() => vi.useRealTimers());

const mount = async () => {
  const { createSyncIndicator } = await import('./syncIndicator');
  return createRoot(dispose => {
    createSyncIndicator();
    return dispose;
  });
};

it('does not read the status as it appears', async () => {
  const dispose = await mount();
  expect(store.poll).not.toHaveBeenCalled();
  dispose();
});

it('reads on its slow cadence only while the live channel is down', async () => {
  const dispose = await mount();
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS);
  expect(store.poll).toHaveBeenCalledTimes(1);
  store.live.value = true;
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS);
  expect(store.poll).toHaveBeenCalledTimes(1);
  dispose();
});
