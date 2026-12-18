import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadInBackground,
  staleBundleDetected,
  startStaleBundleWatch,
} from './staleBundle';

// staleBundle.ts is browser-only (window, sessionStorage, location) — the
// vitest environment is node (vitest.config.ts), so all three are stubbed
// per test rather than switching the whole suite to jsdom for one file.
const stubBrowserGlobals = () => {
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  });
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });

  const listeners = new Map<string, (event: Event) => void>();
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: (event: Event) => void) => {
      listeners.set(type, listener);
    },
    removeEventListener: (type: string) => {
      listeners.delete(type);
    },
  });
  const dispatchPreloadError = () => {
    const event = { preventDefault: vi.fn(), defaultPrevented: false };
    listeners.get('vite:preloadError')?.(event as unknown as Event);
    return event;
  };

  return { reload, dispatchPreloadError };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startStaleBundleWatch', () => {
  // staleBundleDetected has no reset export (by design — production only
  // ever moves it false → true, recovered by a full reload), so the
  // already-detected case runs last.
  it('reloads once, silently, on the first vite:preloadError this tab has seen', () => {
    const { reload, dispatchPreloadError } = stubBrowserGlobals();
    startStaleBundleWatch();

    const event = dispatchPreloadError();

    expect(event.preventDefault).toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(staleBundleDetected()).toBe(false);
  });

  it('stops reacting once the returned cleanup has run', () => {
    const { reload, dispatchPreloadError } = stubBrowserGlobals();
    const stop = startStaleBundleWatch();
    stop();

    dispatchPreloadError();

    expect(reload).not.toHaveBeenCalled();
  });

  // The post-sync cache refresh loads its code in the background: on a stale
  // tab that fetch fails, and reloading then could land mid-edit.
  it('a failure during a background load neither reloads nor shows the modal, and the load resolves undefined', async () => {
    const { reload, dispatchPreloadError } = stubBrowserGlobals();
    startStaleBundleWatch();

    // As the build's import wrapper does: dispatch the event, and throw only
    // if no handler marked it handled.
    const result = await loadInBackground(async () => {
      const event = dispatchPreloadError();
      if (!event.preventDefault.mock.calls.length) throw new Error('404');
      return undefined;
    });

    expect(result).toBeUndefined();
    expect(reload).not.toHaveBeenCalled();
    expect(staleBundleDetected()).toBe(false);
    expect(sessionStorage.getItem('staleBundleReloaded')).toBeNull();
  });

  it('a background load that rejects outright resolves undefined', async () => {
    stubBrowserGlobals();
    await expect(
      loadInBackground(() => Promise.reject(new Error('404')))
    ).resolves.toBeUndefined();
  });

  it('once the background load has settled, a failure reloads as usual', async () => {
    const { reload, dispatchPreloadError } = stubBrowserGlobals();
    startStaleBundleWatch();
    await loadInBackground(async () => 'module');

    dispatchPreloadError();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('shows the stuck-bundle signal instead of reloading again if the flag is already set', () => {
    const { reload, dispatchPreloadError } = stubBrowserGlobals();
    sessionStorage.setItem('staleBundleReloaded', '1');
    startStaleBundleWatch();

    const event = dispatchPreloadError();

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(staleBundleDetected()).toBe(true);
  });
});
