import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGlobalActions } from './globalActions';
import { bindingRegistered, registeredActions } from '../ui/utils/keyActions';
import { ALT_SHIFT_S, ESCAPE } from '../ui/utils/shortcuts';

// The Escape ladder's tail (spec/keyboard KB-X5). Node environment, so
// `document` is stubbed with just the two queries the rung makes.

const escapeRung = () =>
  registeredActions().find(action => action.shortcut === ESCAPE)!;

const setUp = (
  openModal: boolean,
  syncAvailable = true,
  syncWithheldReason: string | undefined = undefined
) => {
  vi.stubGlobal('document', {
    querySelectorAll: () => [],
    querySelector: (selector: string) =>
      selector === 'dialog:modal' && openModal ? {} : null,
  });
  const handlers = {
    syncNow: vi.fn(),
    openSync: vi.fn(),
    syncAvailable: () => syncAvailable,
    syncWithheldReason: () => syncWithheldReason,
    requestLogout: vi.fn(),
    exitFullScreen: vi.fn(() => false),
    navigateUp: vi.fn(),
  };
  createGlobalActions(handlers);
  return handlers;
};

afterEach(() => {
  for (const action of registeredActions()) action.dispose();
  vi.unstubAllGlobals();
});

describe('KB-X5 — Escape navigates up, except under an open modal', () => {
  it('navigates up with no dialog open', () => {
    const handlers = setUp(false);
    escapeRung().run();
    expect(handlers.navigateUp).toHaveBeenCalledOnce();
  });
  it('stops at an open modal dialog — a press that escaped it (focus on <body>) never leaves the screen beneath', () => {
    const handlers = setUp(true);
    escapeRung().run();
    expect(handlers.navigateUp).not.toHaveBeenCalled();
    expect(handlers.exitFullScreen).not.toHaveBeenCalled();
  });
});

// A standalone central server has no upstream to sync with, so the palette
// offers no sync rows and the sync binding does nothing (OMS-REG-FTR-03.28).
describe('OMS-REG-FTR-03.28 — no sync actions on a standalone central server', () => {
  const syncActions = () =>
    registeredActions().filter(
      action => action.name === 'sync' || action.name === 'button.sync-details'
    );

  it('offers both sync actions and the sync binding where sync is available', () => {
    setUp(false);
    expect(syncActions()).toHaveLength(2);
    expect(syncActions().every(action => action.disabled?.() !== true)).toBe(
      true
    );
    expect(bindingRegistered(ALT_SHIFT_S)).toBe(true);
  });
  it('disables both sync actions, and with them the sync binding, where it is not', () => {
    setUp(false, false);
    expect(syncActions()).toHaveLength(2);
    expect(syncActions().every(action => action.disabled?.() === true)).toBe(
      true
    );
    expect(bindingRegistered(ALT_SHIFT_S)).toBe(false);
  });
});

// On a central server only a server admin can start a sync (issue #3352). For
// anyone else the Sync row stays listed as unavailable with the reason, its key
// does nothing (KB-R3), and Sync details still opens the window.
describe('OMS-REG-KBD-01.37 — Sync withheld from a non-admin on central', () => {
  const action = (name: string) =>
    registeredActions().find(a => a.name === name)!;

  it('lists Sync as unavailable with the reason, and keeps Sync details', () => {
    const handlers = setUp(false, true, 'Only server administrators');
    expect(action('sync').disabledReason?.()).toBe(
      'Only server administrators'
    );
    expect(action('button.sync-details').disabled?.()).not.toBe(true);
    expect(action('button.sync-details').disabledReason?.()).toBeUndefined();
    action('button.sync-details').run();
    expect(handlers.openSync).toHaveBeenCalledOnce();
  });
});
