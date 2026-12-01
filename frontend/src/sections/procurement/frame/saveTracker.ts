import {
  batch,
  createEffect,
  createMemo,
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
 * Follows the tender page's saves for the header's status: the changes saved
 * as they are made, straight on the page, with no Save button (Plan's
 * fields and documents, Evaluate's decisions, ranks, comments and notes, the
 * Items list's moves and deletes, Source's route and Remove). A window with
 * its own Save or confirm button shows its own busy state and refusal, and
 * isn't counted. Each save is handed to `track` as it starts, under a key
 * naming what it changes, as a path of `:`-separated parts
 * (`plan:shown:incoterm`, `items:list:move`), so a whole area can be named by
 * the start of its keys: its scope (`plan`, `items:list`).
 *
 * A save that isn't kept leaves the page "Not saved" until one of these:
 *
 * - the same thing is saved again, and kept;
 * - the place holding the change goes: its tab is left, or its Evaluate line
 *   closed, and the typing goes with it (`discard`);
 * - the area re-reads what it shows from the server after the failure, so the
 *   screen shows what is kept again (`refresh`). Each area names only the
 *   keys whose values that re-read redraws: a field still holding the user's
 *   typing isn't redrawn by it, so its failure stays.
 *
 * A later save of something else doesn't put a failure right on its own.
 */
export interface SaveTracker {
  state: Accessor<SaveState>;
  /**
   * Counts `work` as a save of `key` until it settles, and records whether it
   * was kept: `work` resolves to whether it was, as the save itself decides,
   * and a rejected promise is never kept. Resolves (or rejects) as `work`
   * does. Of two saves of the same key, the one started last decides,
   * whichever answers first.
   */
  track: (key: string, work: Promise<boolean>) => Promise<boolean>;
  /** Forgets every failed save in `scope`: a key, or the start of keys. */
  discard: (scope: string) => void;
  /**
   * Re-reads `scope`'s data from the server: once `work` resolves to a value
   * `fresh(value)` accepts as read, forgets the failed saves in `scope` that
   * had failed before the re-read began. One that failed while it was going
   * stays: the re-read may have been answered before the failure was shown.
   * Resolves (or rejects) as `work` does.
   */
  refresh: <T>(
    scope: string,
    work: Promise<T>,
    fresh: (value: T) => boolean
  ) => Promise<T>;
  /**
   * Forgets the failed saves in `scope` so far: what it shows was just
   * replaced by the server's answer to another save.
   */
  refreshed: (scope: string) => void;
  /** Starts afresh, for another tender: saves still going in are ignored. */
  reset: () => void;
  /** Counts the `reset`s: changes as the page starts afresh for another
   * tender. */
  resets: Accessor<number>;
}

/** Counts one save for the header's save status, under a key already chosen
 * (`SaveTracker.track`). */
export type TrackSave = (work: Promise<boolean>) => Promise<boolean>;

/** Counts nothing: a save the header's status doesn't follow. */
export const notCounted: TrackSave = work => work;

/** Whether `key` is in `scope`: the key itself, or a key under it. */
export const inScope = (key: string, scope: string): boolean =>
  key === scope || key.startsWith(`${scope}:`);

export const createSaveTracker = (): SaveTracker => {
  const [pending, setPending] = createSignal(0);
  // The keys whose last save wasn't kept, each with the number of its
  // failure, in the order failures happened.
  const [failed, setFailed] = createSignal<ReadonlyMap<string, number>>(
    new Map()
  );
  // Per key, the number of the save started last: only it decides.
  const latest = new Map<string, number>();
  let started = 0;
  let failures = 0;
  let generation = 0;
  const [resets, setResets] = createSignal(0);

  const setFailure = (key: string, failure: boolean) => {
    const current = untrack(failed);
    if (!failure && !current.has(key)) return;
    const next = new Map(current);
    if (failure) next.set(key, ++failures);
    else next.delete(key);
    setFailed(next);
  };

  /** Forgets the failures in `scope` numbered `upTo` or lower. */
  const forget = (scope: string, upTo: number) => {
    const current = untrack(failed);
    const next = new Map(
      [...current].filter(
        ([key, number]) => !(inScope(key, scope) && number <= upTo)
      )
    );
    if (next.size !== current.size) setFailed(next);
  };

  const track: SaveTracker['track'] = async (key, work) => {
    const mine = generation;
    const number = ++started;
    latest.set(key, number);
    setPending(count => count + 1);
    let ok = false;
    try {
      ok = await work;
      return ok;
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

  const refresh: SaveTracker['refresh'] = async (scope, work, fresh) => {
    const mine = generation;
    const before = failures;
    const value = await work;
    if (mine === generation && fresh(value)) forget(scope, before);
    return value;
  };

  // A memo, so what reads it (the announcer's timer) reruns only when the
  // state changes, not with every save started or settled under it.
  const state = createMemo<SaveState>(() =>
    pending() > 0 ? 'saving' : failed().size > 0 ? 'failed' : 'saved'
  );

  return {
    state,
    track,
    discard: scope => forget(scope, Infinity),
    refresh,
    refreshed: scope => forget(scope, failures),
    reset: () => {
      generation += 1;
      latest.clear();
      batch(() => {
        setPending(0);
        setFailed(new Map<string, number>());
        setResets(generation);
      });
    },
    resets,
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
 * is the same words as the last. When the page moves to another tender
 * (`resets` changes), the status starts afresh at Saved: as on opening, the
 * text is cleared and nothing is read out.
 */
export const createSaveAnnouncement = (
  state: Accessor<SaveState>,
  resets: Accessor<number> = () => 0,
  savingAfterMs = ANNOUNCE_SAVING_AFTER_MS
): Accessor<SaveState | undefined> => {
  const [said, setSaid] = createSignal<SaveState>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  // The reset count the announcer last saw. Kept here rather than taken from
  // `on`'s previous input: with `defer`, the first run that happens gets no
  // previous input, and a move to another tender before any save would be
  // read out as Saved.
  let seen = untrack(resets);
  createEffect(
    on(
      [state, resets],
      ([next, reset]) => {
        clearTimeout(timer);
        if (reset !== seen) {
          seen = reset;
          return setSaid(undefined);
        }
        if (next !== 'saving') return setSaid(next);
        setSaid(undefined);
        timer = setTimeout(() => setSaid('saving'), savingAfterMs);
      },
      { defer: true }
    )
  );
  return said;
};
