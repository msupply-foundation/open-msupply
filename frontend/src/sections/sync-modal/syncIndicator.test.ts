import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { SYNC_INDICATOR_REFRESH_MS } from '../../config';

// The sync cell leaves the session's first status read to the sync watch,
// which waits for the live channel (#3299): reading here as well sent the same
// request twice on every page load. Its own reads are the slow fallback, made
// while the channel is down, or while it still has no status — a first read
// that failed (spec/chrome/behaviours.md › sync status).

const store = vi.hoisted(() => ({
  poll: vi.fn(),
  read: vi.fn(),
  live: { value: false },
  status: { value: undefined as object | undefined },
}));
vi.mock('../../api/syncStore', () => ({
  syncStatus: () => store.status.value,
  pushQueueCount: () => undefined,
  liveConnected: () => store.live.value,
  pollSyncStatus: store.poll,
  readSyncStatusUnlessPending: store.read,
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
  store.read.mockClear();
  store.live.value = false;
  store.status.value = undefined;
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

it('with a status, reads on its slow cadence only while the live channel is down', async () => {
  store.status.value = {};
  const dispose = await mount();
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS);
  expect(store.poll).toHaveBeenCalledTimes(1);
  store.live.value = true;
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS);
  expect(store.poll).toHaveBeenCalledTimes(1);
  expect(store.read).not.toHaveBeenCalled();
  dispose();
});

// The session's first read failed with the channel up: nothing else would
// read until the next live frame, minutes away on a quiet site.
it('reads minutely while it has no status, even with the channel up', async () => {
  store.live.value = true;
  const dispose = await mount();
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS);
  expect(store.read).toHaveBeenCalledTimes(1);
  store.status.value = {};
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS * 3);
  expect(store.read).toHaveBeenCalledTimes(1);
  expect(store.poll).not.toHaveBeenCalled();
  dispose();
});
