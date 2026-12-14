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
vi.mock('../auth/authContext', async () => {
  const { createSignal } = await import('solid-js');
  const [reLoginRequired, setReLoginRequired] = createSignal(false);
  return { reLoginRequired, setReLoginRequired, checkAuth: vi.fn() };
});
vi.mock('../store/storeContext', () => ({
  refetchStoreContext: vi.fn(),
  currentStoreId: () => undefined,
}));
vi.mock('../domain/masterList/masterListResource', () => ({
  masterListsResource: { refetch: vi.fn() },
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

// The status reads at session start and on each established channel
// (spec/sync-modal/contract.md § Channel heartbeat; #3299). A page load used to
// read twice: once for the sync cell as it appeared, and once for the channel
// a few ms later. Now the first read waits for the channel, so that one read
// is also made after the subscription is up and misses no change.
describe('status reads at session start', () => {
  const statusReads = async () => {
    const { graphqlFetch } = await import('./graphql');
    const fetch = vi.mocked(graphqlFetch);
    fetch.mockClear();
    return fetch;
  };

  it('reads once on a page load, after the channel is up', async () => {
    const fetch = await statusReads();
    await load();
    vi.advanceTimersByTime(50);
    expect(fetch).not.toHaveBeenCalled();
    subs[0].onEstablished?.();
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reads without the channel when it is slow, and again once it is up', async () => {
    const fetch = await statusReads();
    await load();
    vi.advanceTimersByTime(999);
    expect(fetch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    // The read came before the subscription, so a change between the two is
    // only caught by the channel's own read.
    subs[0].onEstablished?.();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reads at once when the channel fails before it is up', async () => {
    const fetch = await statusReads();
    await load();
    subs[0].onFailure();
    expect(fetch).toHaveBeenCalledTimes(1);
    // Not a second time when the wait runs out.
    vi.advanceTimersByTime(999);
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    subs[1].onEstablished?.();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reads again on every reconnect', async () => {
    const fetch = await statusReads();
    await load();
    subs[0].onEstablished?.();
    subs[0].onFailure();
    vi.advanceTimersByTime(1_000);
    subs[1].onEstablished?.();
    subs[1].onFailure();
    vi.advanceTimersByTime(2_000);
    subs[2].onEstablished?.();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not read after logout, and the next session reads first again', async () => {
    const fetch = await statusReads();
    const { startSyncWatch, stopSyncWatch } = await load();
    stopSyncWatch();
    vi.advanceTimersByTime(60_000);
    expect(fetch).not.toHaveBeenCalled();
    startSyncWatch();
    vi.advanceTimersByTime(1_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

// Logging out doesn't reload the page, so the status has to be cleared with
// the session that read it (#3299, OMS-REG-FTR-03.29: the next session shows
// "Waiting…" until its own first status arrives).
describe('the status at logout', () => {
  const readAnswers = async () => {
    const { graphqlFetch } = await import('./graphql');
    const fetch = vi.mocked(graphqlFetch);
    const answers: ((paused: boolean) => void)[] = [];
    fetch.mockImplementation(
      () =>
        new Promise(resolve =>
          answers.push(paused =>
            resolve({
              kind: 'success',
              data: {
                latestSyncStatus: {
                  __typename: 'FullSyncStatusV7Node',
                  isSyncing: false,
                  summary: { started: '2026-01-01T00:00:00Z' },
                },
                numberOfRecordsInPushQueue: 4,
                isSyncPaused: paused,
                isMaintenanceMode: false,
                isSyncApiPaused: false,
              },
            } as never)
          )
        )
    );
    return answers;
  };

  it('leaves the next session nothing of the last one’s status', async () => {
    const answers = await readAnswers();
    const store = await load();
    subs[0].onEstablished?.();
    answers.shift()?.(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.syncStatus()).toBeDefined();
    expect(store.pushQueueCount()).toBe(4);
    expect(store.syncBlocked()).toBe(true);

    store.stopSyncWatch();
    store.startSyncWatch();
    expect(store.syncStatus()).toBeUndefined();
    expect(store.pushQueueCount()).toBeUndefined();
    expect(store.syncBlocked()).toBe(false);
  });

  it('drops a read the last session made that lands after it ended', async () => {
    const answers = await readAnswers();
    const store = await load();
    subs[0].onEstablished?.();
    store.stopSyncWatch();
    store.startSyncWatch();
    answers.shift()?.(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.syncStatus()).toBeUndefined();
  });
});
