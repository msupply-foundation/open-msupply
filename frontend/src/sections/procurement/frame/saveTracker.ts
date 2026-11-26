import {
  batch,
  createEffect,
  createSignal,
  on,
  onCleanup,
  untrack,
  type Accessor,
} from 'solid-js';

/**
 * What the tender header's save status says (spec/procurement ui-surface S1 ›
 * header › save status):
 *
 * - `saving`: a change is going in.
 * - `saved`: nothing is going in, and every change made on the page has been
 *   kept. The state a tender opens in.
 * - `failed`: a change was not kept, and hasn't been made again since.
 */
export type SaveState = 'saved' | 'saving' | 'failed';

/**
 * Follows the tender page's saves for the header's status. Each save is
 * handed to `track` as it starts, under a key naming what it changes (a Plan
 * field, a line, a supplier). A save that isn't kept leaves the page "Not
 * saved" until the same thing is saved again: a later save of something else
 * doesn't put it right. A window's saves are forgotten with `discard` when the
 * window closes without saving, since its change was given up, not lost.
 */
export interface SaveTracker {
  state: Accessor<SaveState>;
  /**
   * Counts `work` as a save of `key` until it settles, and records whether it
   * was kept: `kept(value)` decides, and a rejected promise is never kept.
   * Resolves (or rejects) as `work` does. Of two saves of the same key, the
   * one started last decides, whichever answers first.
   */
  track: <T>(
    key: string,
    work: Promise<T>,
    kept: (value: T) => boolean
  ) => Promise<T>;
  /** Forgets that a save of `key` wasn't kept. */
  discard: (key: string) => void;
  /** Starts afresh, for another tender: saves still going in are ignored. */
  reset: () => void;
}

/** Counts one save for the header's save status, under a key already chosen
 * (`SaveTracker.track`). */
export type TrackSave = <T>(
  work: Promise<T>,
  kept: (value: T) => boolean
) => Promise<T>;

/** Counts nothing: for state built outside the tender page (a unit test). */
export const untracked: TrackSave = work => work;

export const createSaveTracker = (): SaveTracker => {
  const [pending, setPending] = createSignal(0);
  const [failed, setFailed] = createSignal<ReadonlySet<string>>(new Set());
  // Per key, the number of the save started last: only it decides.
  const latest = new Map<string, number>();
  let started = 0;
  let generation = 0;

  const setFailure = (key: string, failure: boolean) => {
    const current = untrack(failed);
    if (current.has(key) === failure) return;
    const next = new Set(current);
    if (failure) next.add(key);
    else next.delete(key);
    setFailed(next);
  };

  const track: SaveTracker['track'] = async (key, work, kept) => {
    const mine = generation;
    const number = ++started;
    latest.set(key, number);
    setPending(count => count + 1);
    let ok = false;
    try {
      const value = await work;
      ok = kept(value);
      return value;
    } finally {
      if (mine === generation)
        batch(() => {
          setPending(count => count - 1);
          if (latest.get(key) === number) {
            latest.delete(key);
            setFailure(key, !ok);
          }
        });
    }
  };

  return {
    state: () =>
      pending() > 0 ? 'saving' : failed().size > 0 ? 'failed' : 'saved',
    track,
    discard: key => setFailure(key, false),
    reset: () => {
      generation += 1;
      latest.clear();
      batch(() => {
        setPending(0);
        setFailed(new Set<string>());
      });
    },
  };
};

/** How long a save runs before "Saving…" is read out, in milliseconds. */
export const ANNOUNCE_SAVING_AFTER_MS = 1000;

/**
 * What the header's live region says, so a screen reader hears each save's
 * outcome once (S1 › save status). Nothing as the page opens. A save that
 * answers quickly is heard as "Saved" (or "Not saved") alone; "Saving…" is
 * read out only once a save has run for `ANNOUNCE_SAVING_AFTER_MS`. The text
 * is cleared as each save starts, so the next outcome is heard even when it
 * is the same words as the last.
 */
export const createSaveAnnouncement = (
  state: Accessor<SaveState>,
  savingAfterMs = ANNOUNCE_SAVING_AFTER_MS
): Accessor<SaveState | undefined> => {
  const [said, setSaid] = createSignal<SaveState>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  createEffect(
    on(
      state,
      next => {
        clearTimeout(timer);
        if (next !== 'saving') return setSaid(next);
        setSaid(undefined);
        timer = setTimeout(() => setSaid('saving'), savingAfterMs);
      },
      { defer: true }
    )
  );
  return said;
};
