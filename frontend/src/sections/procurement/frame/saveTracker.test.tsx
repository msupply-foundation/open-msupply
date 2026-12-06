import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANNOUNCE_SAVING_AFTER_MS,
  createSaveAnnouncement,
  createSaveTracker,
  type SaveState,
} from './saveTracker';

/*
 * The tender header's save status (spec/procurement ui-surface S1 › header ›
 * save status, issue #2444). A .tsx suite so it runs in the `solid` vitest
 * project, whose browser resolve conditions make signals track.
 */

/** A save the test answers by hand. */
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

/** A tracker under a root of its own, as the tender page's is. */
const tracker = () => createRoot(() => createSaveTracker());

/** Lets the tracker's `finally` run. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('createSaveTracker', () => {
  it('reads Saved as the tender opens', () => {
    const saves = tracker();
    expect(saves.state()).toBe('saved');
  });

  it('reads Saving… while a change goes in, then Saved once it is kept', async () => {
    const saves = tracker();
    const save = deferred<boolean>();
    const done = saves.track('plan:reference', save.promise);
    expect(saves.state()).toBe('saving');
    save.resolve(true);
    await expect(done).resolves.toBe(true);
    expect(saves.state()).toBe('saved');
  });

  it('reads Not saved, never Saved, when a change is refused', async () => {
    const saves = tracker();
    await saves.track('plan:reference', Promise.resolve(false));
    expect(saves.state()).toBe('failed');
  });

  it('reads Not saved when the save throws, and passes the error on', async () => {
    const saves = tracker();
    const failure = new Error('offline');
    await expect(
      saves.track('items:list:move', Promise.reject(failure))
    ).rejects.toBe(failure);
    expect(saves.state()).toBe('failed');
  });

  it('reads Saved again once the same change is made again and kept', async () => {
    const saves = tracker();
    await saves.track('plan:reference', Promise.resolve(false));
    await saves.track('plan:reference', Promise.resolve(true));
    expect(saves.state()).toBe('saved');
  });

  it('stays Not saved when something else is kept', async () => {
    const saves = tracker();
    await saves.track('plan:reference', Promise.resolve(false));
    await saves.track('plan:notes', Promise.resolve(true));
    expect(saves.state()).toBe('failed');
  });

  it('reads Saving… while any of several overlapping saves is going in', async () => {
    const saves = tracker();
    const first = deferred<boolean>();
    const second = deferred<boolean>();
    void saves.track('plan:reference', first.promise);
    void saves.track('plan:notes', second.promise);
    first.resolve(true);
    await settle();
    expect(saves.state()).toBe('saving');
    second.resolve(true);
    await settle();
    expect(saves.state()).toBe('saved');
  });

  it('shows Saving… over a failure while another save is going in, then Not saved', async () => {
    const saves = tracker();
    const first = deferred<boolean>();
    const second = deferred<boolean>();
    void saves.track('plan:reference', first.promise);
    void saves.track('plan:notes', second.promise);
    first.resolve(false);
    await settle();
    expect(saves.state()).toBe('saving');
    second.resolve(true);
    await settle();
    expect(saves.state()).toBe('failed');
  });

  it('lets the later of two saves of one thing decide, whichever answers first', async () => {
    const saves = tracker();
    const earlier = deferred<boolean>();
    const later = deferred<boolean>();
    void saves.track('plan:reference', earlier.promise);
    void saves.track('plan:reference', later.promise);
    later.resolve(true);
    await settle();
    // The earlier one fails after the later one was kept: what the user last
    // typed is on the server.
    earlier.resolve(false);
    await settle();
    expect(saves.state()).toBe('saved');
  });

  it('reads Not saved when the later of two saves of one thing fails', async () => {
    const saves = tracker();
    const earlier = deferred<boolean>();
    const later = deferred<boolean>();
    void saves.track('plan:reference', earlier.promise);
    void saves.track('plan:reference', later.promise);
    later.resolve(false);
    earlier.resolve(true);
    await settle();
    expect(saves.state()).toBe('failed');
  });

  it('forgets a refused change once the tab holding it is left', async () => {
    const saves = tracker();
    await saves.track('plan:typed:reference', Promise.resolve(false));
    saves.discard('plan');
    expect(saves.state()).toBe('saved');
  });

  it('keeps a save that fails after its tab was left until the tab is read again', async () => {
    // A Plan field is left by clicking another tab: the save goes in, the tab
    // goes, and the save fails after it.
    const saves = tracker();
    const save = deferred<boolean>();
    const saving = saves.track('plan:typed:reference', save.promise);
    saves.discard('plan');
    save.resolve(false);
    await saving;
    expect(saves.state()).toBe('failed');
    // Back on Plan, its read shows every box as the server keeps it.
    await saves.refresh('plan', Promise.resolve('plan'), () => true);
    expect(saves.state()).toBe('saved');
  });

  it("starts afresh for another tender, ignoring the last tender's saves", async () => {
    const saves = tracker();
    const inFlight = deferred<boolean>();
    await saves.track('plan:notes', Promise.resolve(false));
    void saves.track('plan:reference', inFlight.promise);
    saves.reset();
    expect(saves.state()).toBe('saved');
    inFlight.resolve(false);
    await settle();
    expect(saves.state()).toBe('saved');
  });
});

describe('createSaveTracker › clearing on a refresh (#2444)', () => {
  const fail = (
    saves: ReturnType<typeof createSaveTracker>,
    key: string
  ): Promise<boolean> => saves.track(key, Promise.resolve(false));

  it('forgets a failure once its area is re-read from the server after it', async () => {
    const saves = tracker();
    await fail(saves, 'items:list:move');
    await saves.refresh('items:list', Promise.resolve('lines'), () => true);
    expect(saves.state()).toBe('saved');
  });

  it('keeps a failure when the re-read could not be read', async () => {
    const saves = tracker();
    await fail(saves, 'items:list:move');
    await saves.refresh('items:list', Promise.resolve(undefined), read =>
      Boolean(read)
    );
    expect(saves.state()).toBe('failed');
  });

  it('keeps a failure outside the area re-read', async () => {
    const saves = tracker();
    await fail(saves, 'plan:shown:incoterm');
    await fail(saves, 'plan:typed:reference');
    await saves.refresh('items:list', Promise.resolve('lines'), () => true);
    expect(saves.state()).toBe('failed');
    saves.discard('plan:shown:incoterm');
    expect(saves.state()).toBe('failed');
  });

  it('keeps a failure that came while the re-read was going', async () => {
    const saves = tracker();
    const reread = deferred<string>();
    const refreshing = saves.refresh('source:tab', reread.promise, () => true);
    await fail(saves, 'source:tab:remove-suppliers');
    reread.resolve('suppliers');
    await refreshing;
    expect(saves.state()).toBe('failed');
  });

  it('keeps a failure that came again after the re-read began', async () => {
    const saves = tracker();
    await fail(saves, 'source:tab:route');
    const reread = deferred<string>();
    const refreshing = saves.refresh('source:tab', reread.promise, () => true);
    await fail(saves, 'source:tab:route');
    reread.resolve('suppliers');
    await refreshing;
    expect(saves.state()).toBe('failed');
  });

  it("forgets the failures in an area another save's answer just redrew", async () => {
    const saves = tracker();
    await fail(saves, 'plan:shown:incoterm');
    await fail(saves, 'plan:typed:reference');
    saves.refreshed('plan:shown');
    // Our reference still holds what was typed.
    expect(saves.state()).toBe('failed');
    saves.discard('plan');
    expect(saves.state()).toBe('saved');
  });

  it('names an area by whole parts of its keys only', async () => {
    const saves = tracker();
    await fail(saves, 'evaluate:line-10:shown:quote:q1:rank');
    saves.refreshed('evaluate:line-1');
    expect(saves.state()).toBe('failed');
    saves.refreshed('evaluate:line-10:shown');
    expect(saves.state()).toBe('saved');
  });

  it("ignores a re-read from the last tender's page", async () => {
    const saves = tracker();
    const reread = deferred<string>();
    const refreshing = saves.refresh('items:list', reread.promise, () => true);
    saves.reset();
    await fail(saves, 'items:list:move');
    reread.resolve('lines');
    await refreshing;
    expect(saves.state()).toBe('failed');
  });
});

describe('createSaveAnnouncement', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = () =>
    createRoot(dispose => {
      const [state, setState] = createSignal<SaveState>('saved');
      const said = createSaveAnnouncement(state);
      return { said, setState, dispose };
    });

  it('says nothing as the page opens', () => {
    const { said, dispose } = setup();
    expect(said()).toBeUndefined();
    dispose();
  });

  it('says Saved once a quick save is answered, without Saving… first', () => {
    const { said, setState, dispose } = setup();
    setState('saving');
    expect(said()).toBeUndefined();
    vi.advanceTimersByTime(ANNOUNCE_SAVING_AFTER_MS - 1);
    setState('saved');
    vi.runAllTimers();
    expect(said()).toBe('saved');
    dispose();
  });

  it('says Saving… once a save has run for a while', () => {
    const { said, setState, dispose } = setup();
    setState('saving');
    vi.advanceTimersByTime(ANNOUNCE_SAVING_AFTER_MS);
    expect(said()).toBe('saving');
    setState('saved');
    expect(said()).toBe('saved');
    dispose();
  });

  it('clears as each save starts, so the next Saved is heard again', () => {
    const { said, setState, dispose } = setup();
    setState('saving');
    setState('saved');
    expect(said()).toBe('saved');
    setState('saving');
    expect(said()).toBeUndefined();
    setState('saved');
    expect(said()).toBe('saved');
    dispose();
  });

  it('says nothing as the page moves to another tender, after Not saved or mid-save', async () => {
    vi.useRealTimers();
    const { saves, said, dispose } = createRoot(dispose => {
      const saves = tracker();
      const said = createSaveAnnouncement(saves.state, saves.resets, 0);
      return { saves, said, dispose };
    });
    await saves.track('plan:shown:incoterm', Promise.resolve(false));
    expect(said()).toBe('failed');
    saves.reset();
    expect(saves.state()).toBe('saved');
    expect(said()).toBeUndefined();

    void saves.track('plan:shown:incoterm', new Promise<boolean>(() => {}));
    await settle();
    expect(said()).toBe('saving');
    saves.reset();
    await settle();
    expect(said()).toBeUndefined();

    // The new tender's own saves are heard as before.
    await saves.track('plan:shown:incoterm', Promise.resolve(true));
    expect(said()).toBe('saved');
    dispose();
  });

  it('says nothing as the page moves to another tender before any save', async () => {
    vi.useRealTimers();
    const { saves, said, dispose } = createRoot(dispose => {
      const saves = tracker();
      const said = createSaveAnnouncement(saves.state, saves.resets, 0);
      return { saves, said, dispose };
    });
    saves.reset();
    await settle();
    expect(said()).toBeUndefined();
    saves.reset();
    await settle();
    expect(said()).toBeUndefined();

    // The new tender's first save is heard as before.
    await saves.track('plan:shown:incoterm', Promise.resolve(true));
    expect(said()).toBe('saved');
    dispose();
  });

  it('says Saving… a second after the first save starts, however many more start meanwhile', () => {
    const { saves, said, dispose } = createRoot(dispose => {
      const saves = createSaveTracker();
      const said = createSaveAnnouncement(saves.state, saves.resets);
      return { saves, said, dispose };
    });
    const first = deferred<boolean>();
    const second = deferred<boolean>();
    void saves.track('evaluate:line-1:shown:quote:q1:decision', first.promise);
    vi.advanceTimersByTime(ANNOUNCE_SAVING_AFTER_MS - 400);
    // Another decision while the first is going in: still Saving…, so the
    // wait goes on from the first.
    void saves.track('evaluate:line-1:shown:quote:q2:decision', second.promise);
    vi.advanceTimersByTime(400);
    expect(said()).toBe('saving');
    dispose();
  });

  it('says Not saved when a save fails', () => {
    const { said, setState, dispose } = setup();
    setState('saving');
    setState('failed');
    expect(said()).toBe('failed');
    dispose();
  });
});
