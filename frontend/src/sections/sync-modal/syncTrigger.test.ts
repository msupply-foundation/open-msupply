import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncStatusFragment } from '../../api/initialisation.generated';
import {
  SYNC_NOW_STATUS_WAIT_MS,
  SYNC_TRIGGER_BACKSTOP_POLL_MS,
} from '../../config';

// The armed Sync-now trigger's backstop read (spec/sync-modal/contract.md §
// Channel heartbeat; SYNC-03.25): while a manual run is armed the status is
// read on a cadence, so frames that never arrive cannot hold the busy state.
// The real substrate store runs underneath, with the transport mocked at the
// `subscribe` seam and the server at `graphqlFetch`. Both modules keep module
// state, so each test imports fresh copies.

type V7 = Extract<SyncStatusFragment, { __typename: 'FullSyncStatusV7Node' }>;
const v7 = (overrides: Partial<V7> = {}): SyncStatusFragment => ({
  __typename: 'FullSyncStatusV7Node',
  isSyncing: false,
  summary: { started: '2026-01-01T00:00:00Z' },
  warningThreshold: 1,
  errorThreshold: 3,
  error: null,
  push: null,
  waitingForIntegration: null,
  pull: null,
  integration: null,
  lastSuccessfulSync: null,
  linkedDescriptions: [],
  ...overrides,
});
const PRE_RUN = v7();
const RUN_DONE = v7({
  summary: { started: '2026-01-01T01:00:00Z' },
  lastSuccessfulSync: {
    started: '2026-01-01T01:00:00Z',
    finished: '2026-01-01T01:00:05Z',
  },
});

type Handlers = { onEstablished?: () => void };
const server = vi.hoisted(() => ({
  status: undefined as unknown,
  paused: false,
  statusReads: 0,
  // Status reads still to fail, answered at once.
  failNext: 0,
  manualSyncs: 0,
  // While set, status reads wait here until the test answers them, oldest
  // first.
  hold: false,
  held: [] as (() => void)[],
  subs: [] as { onEstablished?: () => void }[],
}));

vi.mock('../../api/subscription', () => ({
  subscribe: (_doc: unknown, _vars: unknown, handlers: Handlers) => {
    server.subs.push(handlers);
    return () => {};
  },
}));
vi.mock('../../api/graphql', () => ({
  graphqlFetch: vi.fn(async (doc: { query: string }) => {
    if (doc.query.startsWith('mutation manualSync')) {
      server.manualSyncs++;
      return { kind: 'success', data: { manualSync: 'Sync triggered' } };
    }
    server.statusReads++;
    if (server.failNext > 0) {
      server.failNext--;
      return { kind: 'unexpectedError' };
    }
    const answer = () => ({
      kind: 'success',
      data: {
        latestSyncStatus: server.status,
        numberOfRecordsInPushQueue: 0,
        isSyncPaused: server.paused,
        isMaintenanceMode: false,
        isSyncApiPaused: false,
      },
    });
    if (!server.hold) return answer();
    return new Promise(resolve => server.held.push(() => resolve(answer())));
  }),
}));
vi.mock('../../auth/authContext', () => ({
  reLoginRequired: () => false,
  checkAuth: vi.fn(),
}));
vi.mock('../../store/storeContext', () => ({
  refetchStoreContext: vi.fn(),
  currentStoreId: () => undefined,
}));
vi.mock('../../domain/masterList/masterListResource', () => ({
  masterListsResource: { refetch: vi.fn() },
}));
vi.mock('../../intl', () => ({ invalidateCustomTranslations: vi.fn() }));

// Signed in with the live channel up and the pre-run status read, then Sync
// now pressed — and no frame from the run ever arrives.
const armWithLiveChannelSilent = async () => {
  const store = await import('../../api/syncStore');
  const trigger = await import('./syncTrigger');
  store.startSyncWatch();
  server.subs[0].onEstablished?.();
  await vi.advanceTimersByTimeAsync(0);
  expect(store.liveConnected()).toBe(true);
  trigger.syncNow();
  await vi.advanceTimersByTimeAsync(0);
  expect(trigger.triggerActive()).toBe(true);
  server.statusReads = 0;
  return { ...store, ...trigger };
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { visibilityState: 'visible' })
  );
  server.status = PRE_RUN;
  server.paused = false;
  server.statusReads = 0;
  server.failNext = 0;
  server.manualSyncs = 0;
  server.hold = false;
  server.held.length = 0;
  server.subs.length = 0;
});
afterEach(async () => {
  (await import('../../api/syncStore')).stopSyncWatch();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Sync-now backstop read', () => {
  it('reads the status while armed, and stops once the run’s status arrives', async () => {
    const { triggerActive } = await armWithLiveChannelSilent();

    await vi.advanceTimersByTimeAsync(SYNC_TRIGGER_BACKSTOP_POLL_MS);
    expect(server.statusReads).toBe(1);
    expect(triggerActive()).toBe(true);

    // The run finished; the next read picks it up and releases Sync now.
    server.status = RUN_DONE;
    await vi.advanceTimersByTimeAsync(SYNC_TRIGGER_BACKSTOP_POLL_MS);
    expect(server.statusReads).toBe(2);
    expect(triggerActive()).toBe(false);

    await vi.advanceTimersByTimeAsync(SYNC_TRIGGER_BACKSTOP_POLL_MS * 3);
    expect(server.statusReads).toBe(2);
  });

  it('disarms at logout, so nothing is read from the login page', async () => {
    const { stopSyncWatch, triggerActive } = await armWithLiveChannelSilent();

    stopSyncWatch();
    expect(triggerActive()).toBe(false);
    await vi.advanceTimersByTimeAsync(SYNC_TRIGGER_BACKSTOP_POLL_MS * 3);
    expect(server.statusReads).toBe(0);
  });
});

// Sync now pressed in the moment after a page load, before the first status
// has arrived (that read waits for the live channel, up to ~1 s; #3299).
describe('Sync now before the first status', () => {
  const pressBeforeFirstStatus = async () => {
    const store = await import('../../api/syncStore');
    const trigger = await import('./syncTrigger');
    store.startSyncWatch();
    expect(store.syncStatus()).toBeUndefined();
    trigger.syncNow();
    // Busy from the click itself (OMS-REG-FTR-03.20), status or no status.
    expect(trigger.triggerActive()).toBe(true);
    return { ...store, ...trigger };
  };

  // OMS-REG-FTR-03.30
  it('reads the status first, then stays busy until the run moves on', async () => {
    const { triggerActive } = await pressBeforeFirstStatus();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.statusReads).toBe(1);
    expect(server.manualSyncs).toBe(1);
    expect(triggerActive()).toBe(true);

    // The press's read was the session's first: the page doesn't read again.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(server.statusReads).toBe(1);
    expect(triggerActive()).toBe(true);

    server.status = RUN_DONE;
    await vi.advanceTimersByTimeAsync(SYNC_TRIGGER_BACKSTOP_POLL_MS);
    expect(triggerActive()).toBe(false);
  });

  it('waits for whichever read brings the status, when the channel’s read overtakes its own', async () => {
    server.hold = true;
    const { triggerActive } = await pressBeforeFirstStatus();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.statusReads).toBe(1);
    // The channel comes up while Sync now's read is still out, and reads.
    server.subs[0].onEstablished?.();
    expect(server.statusReads).toBe(2);
    server.held.shift()?.(); // overtaken: publishes nothing
    await vi.advanceTimersByTimeAsync(0);
    expect(server.manualSyncs).toBe(0);
    expect(triggerActive()).toBe(true);
    server.held.shift()?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.manualSyncs).toBe(1);
    expect(triggerActive()).toBe(true);
  });

  // The slow connection from the review of #3299: the page's own first read is
  // already out when Sync now is pressed, and the channel's read overtakes it.
  it('does not overtake a read already on its way, and still waits for the status', async () => {
    server.hold = true;
    const store = await import('../../api/syncStore');
    const { syncNow, triggerActive } = await import('./syncTrigger');
    store.startSyncWatch();
    await vi.advanceTimersByTimeAsync(1_000); // the first read goes out
    expect(server.statusReads).toBe(1);
    syncNow();
    expect(triggerActive()).toBe(true);
    expect(server.statusReads).toBe(1);
    await vi.advanceTimersByTimeAsync(1_500);
    server.subs[0].onEstablished?.(); // overtakes the first read
    server.held.shift()?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.manualSyncs).toBe(0);
    expect(triggerActive()).toBe(true);
    server.held.shift()?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.manualSyncs).toBe(1);
    expect(triggerActive()).toBe(true);
  });

  // The read still on its way has been overtaken, so it will publish nothing:
  // waiting on it would hold the press for the full wait.
  it('reads afresh when the only read on its way has been overtaken', async () => {
    server.hold = true;
    const store = await import('../../api/syncStore');
    const { syncNow, triggerActive } = await import('./syncTrigger');
    store.startSyncWatch();
    await vi.advanceTimersByTimeAsync(1_000); // the first read goes out
    server.failNext = 1;
    server.subs[0].onEstablished?.(); // overtakes it, and fails
    await vi.advanceTimersByTimeAsync(0);
    expect(server.statusReads).toBe(2);
    syncNow();
    expect(server.statusReads).toBe(3);
    server.held.pop()?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.manualSyncs).toBe(1);
    expect(triggerActive()).toBe(true);
  });

  it('starts the sync anyway when no status arrives in time', async () => {
    server.hold = true; // and never answered
    const { triggerActive } = await pressBeforeFirstStatus();
    await vi.advanceTimersByTimeAsync(SYNC_NOW_STATUS_WAIT_MS - 1);
    expect(server.manualSyncs).toBe(0);
    expect(triggerActive()).toBe(true);
    // Only the press's read: the backstop doesn't pile reads on top of it.
    expect(server.statusReads).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.manualSyncs).toBe(1);
    expect(triggerActive()).toBe(true);
  });

  it('does not start a sync the read shows is paused', async () => {
    server.paused = true;
    const { triggerActive } = await pressBeforeFirstStatus();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.manualSyncs).toBe(0);
    expect(triggerActive()).toBe(false);
  });

  it('starts one sync however many times it is pressed while reading', async () => {
    server.hold = true;
    const { syncNow } = await pressBeforeFirstStatus();
    syncNow();
    syncNow();
    server.hold = false;
    server.held.splice(0).forEach(answer => answer());
    await vi.advanceTimersByTimeAsync(0);
    expect(server.statusReads).toBe(1);
    expect(server.manualSyncs).toBe(1);
  });

  it('starts nothing if the user signs out while it reads', async () => {
    server.hold = true;
    const { stopSyncWatch, triggerActive } = await pressBeforeFirstStatus();
    stopSyncWatch();
    server.hold = false;
    server.held.splice(0).forEach(answer => answer());
    await vi.advanceTimersByTimeAsync(0);
    expect(server.manualSyncs).toBe(0);
    expect(triggerActive()).toBe(false);
  });
});
