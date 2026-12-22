import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncStatusFragment } from '../../api/initialisation.generated';
import { SYNC_TRIGGER_BACKSTOP_POLL_MS } from '../../config';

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

type Handlers = {
  onEstablished?: () => void;
  onData: (data: unknown) => void;
};
const server = vi.hoisted(() => ({
  status: undefined as unknown,
  statusReads: 0,
  triggers: 0,
  subs: [] as Handlers[],
  central: false,
  serverAdmin: false,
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
      server.triggers++;
      return { kind: 'success', data: { manualSync: 'Sync triggered' } };
    }
    server.statusReads++;
    return {
      kind: 'success',
      data: {
        latestSyncStatus: server.status,
        numberOfRecordsInPushQueue: 0,
        isSyncPaused: false,
        isMaintenanceMode: false,
        isSyncApiPaused: false,
      },
    };
  }),
}));
vi.mock('../../auth/authContext', () => ({
  reLoginRequired: () => false,
  checkAuth: vi.fn(),
}));
vi.mock('../../store/storeContext', () => ({
  refetchStoreContext: vi.fn(),
  currentStoreId: () => undefined,
  hasPermissionInAnyStore: (permission: string) =>
    permission === 'SERVER_ADMIN' && server.serverAdmin,
}));
vi.mock('../../api/serverInfo', () => ({
  isCentralServer: () => server.central,
}));
vi.mock('../../api/sharedCaches', () => ({ invalidateSharedCaches: vi.fn() }));
vi.mock('../../intl', () => ({
  invalidateCustomTranslations: vi.fn(),
  t: (key: string) => key,
}));

// Signed in with the live channel up and its first frame (the pre-run status)
// in, then Sync now pressed — and no frame from the run ever arrives.
const armWithLiveChannelSilent = async () => {
  const store = await import('../../api/syncStore');
  const trigger = await import('./syncTrigger');
  store.startSyncWatch();
  server.subs[0].onEstablished?.();
  server.subs[0].onData({
    syncInfoUpdated: {
      syncStatus: server.status,
      numberOfRecordsInPushQueue: 0,
      isSyncPaused: false,
      isMaintenanceMode: false,
      isSyncApiPaused: false,
    },
  });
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
  server.statusReads = 0;
  server.triggers = 0;
  server.subs.length = 0;
  server.central = false;
  server.serverAdmin = false;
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

// On a central server only a server admin can start a sync (issue #3352): for
// anyone else Sync now sends nothing, since the server would refuse it and the
// busy state would have no run to release it.
describe('Who can start a sync', () => {
  const press = async () => {
    const store = await import('../../api/syncStore');
    const trigger = await import('./syncTrigger');
    store.startSyncWatch();
    server.subs[0].onEstablished?.();
    await vi.advanceTimersByTimeAsync(0);
    trigger.syncNow();
    await vi.advanceTimersByTimeAsync(0);
    return trigger;
  };

  it('OMS-REG-SYNC-03.37 — on central, a user who is not a server admin starts nothing', async () => {
    server.central = true;
    const { canTriggerSync, syncWithheldReason, triggerActive } = await press();
    expect(canTriggerSync()).toBe(false);
    expect(syncWithheldReason()).toBe('messages.sync-now-server-admins-only');
    expect(server.triggers).toBe(0);
    expect(triggerActive()).toBe(false);
  });

  it('OMS-REG-SYNC-03.38 — on central, a server admin starts a sync', async () => {
    server.central = true;
    server.serverAdmin = true;
    const { canTriggerSync, syncWithheldReason, triggerActive } = await press();
    expect(canTriggerSync()).toBe(true);
    expect(syncWithheldReason()).toBeUndefined();
    expect(server.triggers).toBe(1);
    expect(triggerActive()).toBe(true);
  });

  it('OMS-REG-SYNC-03.39 — on a remote site, any signed-in user starts a sync', async () => {
    const { canTriggerSync } = await press();
    expect(canTriggerSync()).toBe(true);
    expect(server.triggers).toBe(1);
  });
});
