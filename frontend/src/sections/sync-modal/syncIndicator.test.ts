import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { SYNC_INDICATOR_REFRESH_MS } from '../../config';

// The sync cell leaves the session's first status to the sync watch, which
// gets it from the live channel (#3299): reading here as well sent the same
// request twice on every page load. Its own reads are the slow fallback, made
// while the channel is down, or until the server has answered — a first read
// that failed, or a first frame the server skipped
// (spec/chrome/behaviours.md › sync status).

const store = vi.hoisted(() => ({
  poll: vi.fn(),
  live: { value: false },
  status: { value: undefined as object | undefined },
  answered: { value: false },
}));
vi.mock('../../api/syncStore', () => ({
  syncStatus: () => store.status.value,
  syncStatusAnswered: () => store.answered.value,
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
  store.status.value = undefined;
  store.answered.value = false;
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
  store.answered.value = true;
  const dispose = await mount();
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS);
  expect(store.poll).toHaveBeenCalledTimes(1);
  store.live.value = true;
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS);
  expect(store.poll).toHaveBeenCalledTimes(1);
  dispose();
});

// The session's first read failed, or the server skipped the first frame,
// with the channel up: nothing else would read until the next live frame,
// minutes away on a quiet site.
it('reads minutely until the server has answered, even with the channel up', async () => {
  store.live.value = true;
  const dispose = await mount();
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS);
  expect(store.poll).toHaveBeenCalledTimes(1);
  store.status.value = {};
  store.answered.value = true;
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS * 3);
  expect(store.poll).toHaveBeenCalledTimes(1);
  dispose();
});

// A standalone central server never syncs, so its answer is "no status". That
// is an answer: asking again every minute would only get the same one.
it('stops reading once the server has answered with no status', async () => {
  store.live.value = true;
  store.answered.value = true;
  const dispose = await mount();
  vi.advanceTimersByTime(SYNC_INDICATOR_REFRESH_MS * 5);
  expect(store.poll).not.toHaveBeenCalled();
  dispose();
});
