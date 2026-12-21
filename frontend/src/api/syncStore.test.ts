import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The live channel's reconnect rules (spec/sync-modal/contract.md § Substrate —
// reconnect with backoff, and the Channel heartbeat clause). The transport is
// mocked at the `subscribe` seam, so each connection attempt is one entry in
// `subs` whose handlers the test drives. The store keeps module state, so each
// test imports a fresh copy.

type Handlers = {
  onData: (data: unknown) => void;
  onFailure: () => void;
  onEstablished?: () => void;
};
const subs = vi.hoisted(() => [] as Handlers[]);

vi.mock('./subscription', () => ({
  subscribe: (_doc: unknown, _vars: unknown, handlers: Handlers) => {
    subs.push(handlers);
    return () => {};
  },
}));
// The catch-up read on each established channel; inert here.
vi.mock('./graphql', () => ({
  graphqlFetch: vi.fn(async () => ({ kind: 'unexpectedError' })),
}));
const after = vi.hoisted(() => ({
  noSiteAccess: false,
  storeId: undefined as string | undefined,
  refetchStoreContext: vi.fn(),
  invalidateSharedCaches: vi.fn(),
}));
vi.mock('../auth/authContext', async () => {
  const { createSignal } = await import('solid-js');
  const [reLoginRequired, setReLoginRequired] = createSignal(false);
  return {
    reLoginRequired,
    setReLoginRequired,
    checkAuth: vi.fn(async () => true),
    noSiteAccess: () => after.noSiteAccess,
  };
});
vi.mock('../store/storeContext', () => ({
  refetchStoreContext: after.refetchStoreContext,
  currentStoreId: () => after.storeId,
}));
vi.mock('./sharedCaches', () => ({
  invalidateSharedCaches: after.invalidateSharedCaches,
}));
vi.mock('../intl', () => ({ invalidateCustomTranslations: vi.fn() }));

const doc = Object.assign(new EventTarget(), {
  visibilityState: 'visible' as DocumentVisibilityState,
});
const becomeVisible = () => doc.dispatchEvent(new Event('visibilitychange'));

const load = async () => {
  const store = await import('./syncStore');
  const auth = (await import('../auth/authContext')) as unknown as {
    setReLoginRequired: (value: boolean) => void;
  };
  store.startSyncWatch();
  return { ...store, ...auth };
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', doc);
  subs.length = 0;
  after.noSiteAccess = false;
  after.storeId = undefined;
  after.refetchStoreContext.mockReset();
  after.invalidateSharedCaches.mockReset();
});
afterEach(async () => {
  (await import('./syncStore')).stopSyncWatch();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('live channel reconnect', () => {
  it('restarts the backoff only after a connection stayed up for 10 s', async () => {
    await load();
    // Acknowledged, then refused at once — an expired session. The delay
    // keeps doubling instead of going back to 1 s at each acknowledgement.
    subs[0].onEstablished?.();
    subs[0].onFailure();
    vi.advanceTimersByTime(999);
    expect(subs).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(subs).toHaveLength(2);

    subs[1].onEstablished?.();
    subs[1].onFailure();
    vi.advanceTimersByTime(1_999);
    expect(subs).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(subs).toHaveLength(3);

    // Up for 10 s, then lost: back to 1 s.
    subs[2].onEstablished?.();
    vi.advanceTimersByTime(10_000);
    subs[2].onFailure();
    vi.advanceTimersByTime(1_000);
    expect(subs).toHaveLength(4);
  });

  it('starts the next session’s backoff afresh', async () => {
    const { startSyncWatch, stopSyncWatch } = await load();
    for (let i = 0; i < 5; i++) {
      subs[subs.length - 1].onFailure();
      vi.advanceTimersByTime(30_000);
    }
    stopSyncWatch();
    startSyncWatch();
    const before = subs.length;
    subs[before - 1].onFailure();
    vi.advanceTimersByTime(1_000);
    expect(subs).toHaveLength(before + 1);
  });

  it('reconnects at once on becoming visible or signing back in, and only while down', async () => {
    const { setReLoginRequired } = await load();
    subs[0].onEstablished?.();
    becomeVisible();
    setReLoginRequired(true);
    setReLoginRequired(false);
    expect(subs).toHaveLength(1);

    subs[0].onFailure();
    becomeVisible();
    expect(subs).toHaveLength(2);

    subs[1].onFailure();
    setReLoginRequired(true);
    expect(subs).toHaveLength(2);
    setReLoginRequired(false);
    expect(subs).toHaveLength(3);
    // The pending backoff timer was cancelled, not left to open a second one.
    vi.advanceTimersByTime(60_000);
    expect(subs).toHaveLength(3);
  });
});

describe('after a sync run completes', () => {
  const runSync = async () => {
    const status = (isSyncing: boolean) => ({
      syncInfoUpdated: { syncStatus: { isSyncing } },
    });
    subs[0].onData(status(true));
    subs[0].onData(status(false));
    await vi.waitFor(() => undefined);
  };

  it('re-fetches the store-scoped data while the user keeps a store (OMS-REG-LGN-02.13)', async () => {
    after.storeId = 's1';
    await load();
    await runSync();
    await vi.waitFor(() => {
      expect(after.refetchStoreContext).toHaveBeenCalledWith('s1');
      expect(after.invalidateSharedCaches).toHaveBeenCalled();
    });
  });

  it('skips the store-scoped data once the user has no store left on the site (OMS-REG-LGN-02.39)', async () => {
    after.storeId = 's1';
    after.noSiteAccess = true;
    await load();
    await runSync();
    await Promise.resolve();
    expect(after.refetchStoreContext).not.toHaveBeenCalled();
    await vi.dynamicImportSettled();
    expect(after.invalidateSharedCaches).not.toHaveBeenCalled();
  });

  // OMS-REG-SYNC-03.31: what a run delivered shows without a reload — a
  // reason added in mSupply reaches every Reason list (#2828).
  it('refreshes the shared caches once per completed run, and only then', async () => {
    const frame = (isSyncing: boolean) => ({
      syncInfoUpdated: {
        numberOfRecordsInPushQueue: 0,
        isSyncPaused: false,
        isMaintenanceMode: false,
        isSyncApiPaused: false,
        syncStatus: { isSyncing },
      },
    });
    await load();
    // The hook checks the user, then loads the cache list on demand; let both
    // land before each assertion.
    const send = async (isSyncing: boolean) => {
      subs[0].onData(frame(isSyncing));
      await vi.dynamicImportSettled();
    };
    subs[0].onEstablished?.();

    await send(false);
    expect(after.invalidateSharedCaches).not.toHaveBeenCalled();

    await send(true);
    await send(true);
    expect(after.invalidateSharedCaches).not.toHaveBeenCalled();

    await send(false);
    await vi.waitFor(() =>
      expect(after.invalidateSharedCaches).toHaveBeenCalledTimes(1)
    );

    await send(false);
    expect(after.invalidateSharedCaches).toHaveBeenCalledTimes(1);
  });
});
