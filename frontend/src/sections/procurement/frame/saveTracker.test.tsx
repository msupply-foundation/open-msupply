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

/** Lets the tracker's `finally` run. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const kept = (ok: boolean) => ok;

describe('createSaveTracker', () => {
  it('reads Saved as the tender opens', () => {
    const saves = createSaveTracker();
    expect(saves.state()).toBe('saved');
  });

  it('reads Saving… while a change goes in, then Saved once it is kept', async () => {
    const saves = createSaveTracker();
    const save = deferred<boolean>();
    const done = saves.track('plan:reference', save.promise, kept);
    expect(saves.state()).toBe('saving');
    save.resolve(true);
    await expect(done).resolves.toBe(true);
    expect(saves.state()).toBe('saved');
  });

  it('reads Not saved, never Saved, when a change is refused', async () => {
    const saves = createSaveTracker();
    await saves.track('plan:reference', Promise.resolve(false), kept);
    expect(saves.state()).toBe('failed');
  });

  it('reads Not saved when the save throws, and passes the error on', async () => {
    const saves = createSaveTracker();
    const failure = new Error('offline');
    await expect(
      saves.track('items:line', Promise.reject(failure), () => true)
    ).rejects.toBe(failure);
    expect(saves.state()).toBe('failed');
  });

  it('reads Saved again once the same change is made again and kept', async () => {
    const saves = createSaveTracker();
    await saves.track('plan:reference', Promise.resolve(false), kept);
    await saves.track('plan:reference', Promise.resolve(true), kept);
    expect(saves.state()).toBe('saved');
  });

  it('stays Not saved when something else is kept', async () => {
    const saves = createSaveTracker();
    await saves.track('plan:reference', Promise.resolve(false), kept);
    await saves.track('plan:notes', Promise.resolve(true), kept);
    expect(saves.state()).toBe('failed');
  });

  it('reads Saving… while any of several overlapping saves is going in', async () => {
    const saves = createSaveTracker();
    const first = deferred<boolean>();
    const second = deferred<boolean>();
    void saves.track('plan:reference', first.promise, kept);
    void saves.track('plan:notes', second.promise, kept);
    first.resolve(true);
    await settle();
    expect(saves.state()).toBe('saving');
    second.resolve(true);
    await settle();
    expect(saves.state()).toBe('saved');
  });

  it('shows Saving… over a failure while another save is going in, then Not saved', async () => {
    const saves = createSaveTracker();
    const first = deferred<boolean>();
    const second = deferred<boolean>();
    void saves.track('plan:reference', first.promise, kept);
    void saves.track('plan:notes', second.promise, kept);
    first.resolve(false);
    await settle();
    expect(saves.state()).toBe('saving');
    second.resolve(true);
    await settle();
    expect(saves.state()).toBe('failed');
  });

  it('lets the later of two saves of one thing decide, whichever answers first', async () => {
    const saves = createSaveTracker();
    const earlier = deferred<boolean>();
    const later = deferred<boolean>();
    void saves.track('plan:reference', earlier.promise, kept);
    void saves.track('plan:reference', later.promise, kept);
    later.resolve(true);
    await settle();
    // The earlier one fails after the later one was kept: what the user last
    // typed is on the server.
    earlier.resolve(false);
    await settle();
    expect(saves.state()).toBe('saved');
  });

  it('reads Not saved when the later of two saves of one thing fails', async () => {
    const saves = createSaveTracker();
    const earlier = deferred<boolean>();
    const later = deferred<boolean>();
    void saves.track('plan:reference', earlier.promise, kept);
    void saves.track('plan:reference', later.promise, kept);
    later.resolve(false);
    earlier.resolve(true);
    await settle();
    expect(saves.state()).toBe('failed');
  });

  it("forgets a closed window's refused save", async () => {
    const saves = createSaveTracker();
    await saves.track('items:line', Promise.resolve(false), kept);
    saves.discard('items:line');
    expect(saves.state()).toBe('saved');
  });

  it("starts afresh for another tender, ignoring the last tender's saves", async () => {
    const saves = createSaveTracker();
    const inFlight = deferred<boolean>();
    await saves.track('plan:notes', Promise.resolve(false), kept);
    void saves.track('plan:reference', inFlight.promise, kept);
    saves.reset();
    expect(saves.state()).toBe('saved');
    inFlight.resolve(false);
    await settle();
    expect(saves.state()).toBe('saved');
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

  it('says Not saved when a save fails', () => {
    const { said, setState, dispose } = setup();
    setState('saving');
    setState('failed');
    expect(said()).toBe('failed');
    dispose();
  });
});
