import { isAndroid } from './index';

// Keeps the screen on during a long sync (spec/startup § initialisation,
// spec/sync-modal § status display). Does nothing off Android. A shell
// without the KeepAwake plugin rejects the call, returned as { ok: false }.
// Callers call keepAwake() in an effect and allowSleep() in its cleanup.
// Loading a new page skips that cleanup, so pagehide also calls allowSleep();
// the plugin is loaded by then, so the call goes out before the page goes.
type KeepAwakePlugin = {
  keepAwake: () => Promise<void>;
  allowSleep: () => Promise<void>;
};

export type KeepAwakeResult = { ok: true } | { ok: false; message?: string };

let plugin: KeepAwakePlugin | undefined;
// The load in progress, shared so a call made while another is still loading
// the plugin waits for that load instead of importing it a second time. It
// resolves to a wrapper, never to the plugin: a Capacitor plugin proxy answers
// every property, `then` included, so a promise resolved with it calls
// `plugin.then()`, which rejects ("KeepAwake.then()" is not implemented).
let loading: Promise<{ plugin: KeepAwakePlugin }> | undefined;

const call = async (
  method: keyof KeepAwakePlugin
): Promise<KeepAwakeResult> => {
  if (!isAndroid()) return { ok: false };
  try {
    // A loaded plugin is called without awaiting anything first, so the
    // pagehide call goes out before the page does.
    const loaded =
      plugin ??
      (
        await (loading ??= import('@capacitor/core').then(
          ({ registerPlugin }) => ({
            plugin: (plugin = registerPlugin<KeepAwakePlugin>('KeepAwake')),
          }),
          error => {
            loading = undefined; // the next call tries again
            throw error;
          }
        ))
      ).plugin;
    await loaded[method]();
    return { ok: true };
  } catch (error) {
    return { ok: false, message: String(error) };
  }
};

const allowSleepOnPageHide = () => void allowSleep();

// False once allowSleep() runs, so a keepAwake() still loading the plugin
// doesn't add the listener after it was removed.
let held = false;

export const keepAwake = async (): Promise<KeepAwakeResult> => {
  held = true;
  const result = await call('keepAwake');
  if (result.ok && held) {
    window.addEventListener('pagehide', allowSleepOnPageHide);
  }
  return result;
};

export const allowSleep = (): Promise<KeepAwakeResult> => {
  held = false;
  if (isAndroid()) window.removeEventListener('pagehide', allowSleepOnPageHide);
  return call('allowSleep');
};
