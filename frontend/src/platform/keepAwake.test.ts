import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowSleep, keepAwake } from './keepAwake';

// Off-Android paths only, by stubbing globals (kdd/capacitor-plugins
// fork 4); the plugin calls are verified on a device.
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
