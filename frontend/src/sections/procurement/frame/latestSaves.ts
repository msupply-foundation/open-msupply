import { createSignal, type Accessor } from 'solid-js';

/**
 * Saves made straight from a tender tab's fields, as each change is made
 * (spec/procurement ui-surface S1 › saving), so a field shows the user's
 * latest choice at once and keeps showing it, however slow the server is
 * (#2926):
 *
 * - `save(change)` records the change as its field's latest choice
 *   (`choices`), at once, and queues it. Saves go one at a time, in the order
 *   made, so an answer never arrives after a newer one.
 * - A change to a field whose earlier change is still queued, not yet sent,
 *   takes its place: only the latest choice is sent, and both callers get its
 *   outcome. One already sent is answered as usual.
 * - A field's choice stays until the save of its latest choice settles,
 *   kept or not. While a newer one is still to come, an answer to an older
 *   one (or to another field) doesn't take the field back to an older
 *   choice. Once it settles, the field shows what the server keeps: the
 *   choice, when kept (`send` must have put the answer on screen by then),
 *   or the saved value again, when not.
 *
 * `send` never throws (kdd/state-management); a rejected send counts as not
 * kept. `run` queues other work behind the saves, not merged with any (the
 * Edit tender window's save).
 */
export interface LatestSaves<C> {
  /** Each field's latest choice still saving, in the order first made. */
  choices: Accessor<readonly C[]>;
  /** Shows `change` at once and queues its save; resolves to whether the
   * field's latest choice was kept. */
  save: (change: C) => Promise<boolean>;
  /** Queues `job` behind the saves already made. */
  run: <T>(job: () => Promise<T>) => Promise<T>;
}

export const createLatestSaves = <C>(options: {
  /** The field a change is to: of two changes with one key, the later wins. */
  keyOf: (change: C) => string;
  /** Sends one change; resolves to whether the server kept it. */
  send: (change: C) => Promise<boolean>;
}): LatestSaves<C> => {
  const [chosen, setChosen] = createSignal<ReadonlyMap<string, C>>(new Map());
  let tail: Promise<unknown> = Promise.resolve();
  // Per field, the save queued and not yet sent, which a newer choice for the
  // field replaces.
  const waiting = new Map<string, { change: C; done: Promise<boolean> }>();
  // Per field, the number of its latest choice: only that one's save ends it.
  const latest = new Map<string, number>();
  let made = 0;

  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const next = tail.then(job);
    tail = next.catch(() => undefined);
    return next;
  };

  const settle = (key: string, number: number) => {
    if (latest.get(key) !== number) return;
    latest.delete(key);
    setChosen(current => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  };

  const save = (change: C): Promise<boolean> => {
    const key = options.keyOf(change);
    const number = ++made;
    latest.set(key, number);
    setChosen(current => new Map(current).set(key, change));
    const queued = waiting.get(key);
    if (queued) {
      queued.change = change;
      return queued.done;
    }
    const entry = { change };
    // `run` starts the job on a later tick, so it is listed in `waiting`
    // before it starts.
    const done = run(async () => {
      waiting.delete(key);
      const sent = latest.get(key) ?? number;
      let kept = false;
      try {
        kept = await options.send(entry.change);
        return kept;
      } finally {
        settle(key, sent);
      }
    });
    waiting.set(key, Object.assign(entry, { done }));
    return done;
  };

  return {
    choices: () => [...chosen().values()],
    save,
    run,
  };
};
