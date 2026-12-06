import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowSleep, keepAwake } from './keepAwake';

// Off-Android paths, by stubbing globals (kdd/capacitor-plugins fork 4).
describe('keepAwake / allowSleep (OMS-REG-LGN-03.32–.35, OMS-REG-SYNC-03.33–.35)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does nothing with no window (node / test environment)', async () => {
    expect(await keepAwake()).toEqual({ ok: false });
    expect(await allowSleep()).toEqual({ ok: false });
  });

  it('does nothing in a plain browser tab', async () => {
    vi.stubGlobal('window', {});
    expect(await keepAwake()).toEqual({ ok: false });
    expect(await allowSleep()).toEqual({ ok: false });
  });

  it('does nothing when Capacitor reports the web platform', async () => {
    vi.stubGlobal('window', { Capacitor: { getPlatform: () => 'web' } });
    expect(await keepAwake()).toEqual({ ok: false });
    expect(await allowSleep()).toEqual({ ok: false });
  });
});

// The wrapper's own logic on Android: when the pagehide listener is added.
// The plugin is a mock, so whether the screen really stays on is verified on
// a device. Each test loads a fresh module, since the plugin proxy and the
// held flag live in module scope.
describe('keepAwake / allowSleep on Android (OMS-REG-LGN-03.35)', () => {
  const plugin = {
    keepAwake: vi.fn(() => Promise.resolve()),
    allowSleep: vi.fn(() => Promise.resolve()),
    // Like Capacitor's plugin proxy, which answers every property: awaiting
    // the plugin itself, or resolving a promise with it, calls this.
    then: vi.fn(() => {
      throw new Error('"KeepAwake.then()" is not implemented on android');
    }),
  };

  const load = async () => {
    vi.stubGlobal(
      'window',
      Object.assign(new EventTarget(), {
        Capacitor: { getPlatform: () => 'android' },
      })
    );
    vi.doMock('@capacitor/core', () => ({ registerPlugin: () => plugin }));
    return import('./keepAwake');
  };

  const pageHide = () => window.dispatchEvent(new Event('pagehide'));

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.doUnmock('@capacitor/core');
    vi.clearAllMocks();
  });

  it('adds no pagehide listener when the plugin rejects', async () => {
    plugin.keepAwake.mockRejectedValueOnce(new Error('not implemented'));
    const { keepAwake } = await load();
    expect(await keepAwake()).toEqual({
      ok: false,
      message: 'Error: not implemented',
    });
    pageHide();
    expect(plugin.allowSleep).not.toHaveBeenCalled();
  });

  it('lets the device sleep on pagehide while it is kept awake', async () => {
    const { keepAwake } = await load();
    expect(await keepAwake()).toEqual({ ok: true });
    pageHide();
    // Checked before anything is awaited: the call has to go out while the
    // page is still there.
    expect(plugin.allowSleep).toHaveBeenCalledOnce();
  });

  it('adds no pagehide listener when allowSleep() runs while keepAwake() is still loading the plugin', async () => {
    const { keepAwake, allowSleep } = await load();
    const pending = keepAwake();
    await allowSleep();
    expect(await pending).toEqual({ ok: true });
    pageHide();
    expect(plugin.allowSleep).toHaveBeenCalledOnce();
  });
});
