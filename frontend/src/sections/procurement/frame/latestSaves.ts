import { createSignal, type Accessor } from 'solid-js';

/**
 * Saves made straight from a tender tab's fields and buttons, as each change
 * is made (spec/procurement ui-surface S1 › saving), so a field shows the
 * user's latest choice at once and keeps showing it, however slow the server
 * is (#2926):
 *
 * - `save(change)` records the change as its field's latest choice
 *   (`choices`), at once, and queues it. Saves go one at a time, in the order
 *   made, so an answer never arrives after a newer one.
 * - A change to a field whose earlier change is still queued, not yet sent,
 *   drops that one and is queued last: only the latest choice is sent, and
 *   both callers get its outcome. One already sent is answered as usual.
 *   Queued last, the saves go in the order the choices were last made, the
 *   order `choices` lists them in, so two fields whose changes touch each
 *   other (a quote's decision and its preferred mark) are saved in the order
 *   they show.
 * - A field's choice stays until the save of its latest choice settles,
 *   kept or not. While a newer one is still to come, an answer to an older
 *   one (or to another field) doesn't take the field back to an older
 *   choice. Once it settles, the field shows what the server keeps: the
 *   choice, when kept (`send` must have put the answer on screen by then),
 *   or the saved value again, when not.
 *
 * `send` never throws (kdd/state-management); a rejected send counts as not
 * kept. `run` queues other work behind the saves, not merged with any (the
 * Edit tender window's save). A page with a queue of its own (the Evaluate
 * line's, one per line) passes it as `queue`; `run` is then that queue's.
 */
export interface LatestSaves<C> {
  /** Each field's latest choice still saving, in the order last made. */
  choices: Accessor<readonly C[]>;
  /** Shows `change` at once and queues its save; resolves to whether the
   * field's latest choice was kept. */
  save: (change: C) => Promise<boolean>;
  /** Queues `job` behind the saves already made. */
  run: <T>(job: () => Promise<T>) => Promise<T>;
}

interface Queued<C> {
  change: C;
  number: number;
  /** A newer choice for the field took its place before it was sent. */
  dropped: boolean;
  /** Callers waiting on it: its own, and those of the choices it replaced. */
  settle: { kept: (kept: boolean) => void; failed: (error: unknown) => void }[];
}

export const createLatestSaves = <C>(options: {
  /** The field a change is to: of two changes with one key, the later wins. */
  keyOf: (change: C) => string;
  /** Sends one change; resolves to whether the server kept it. */
  send: (change: C) => Promise<boolean>;
  /** Runs `job` in turn with the saves before it (default: one queue for
   * every change). */
  queue?: (change: C, job: () => Promise<void>) => Promise<void>;
}): LatestSaves<C> => {
  const [chosen, setChosen] = createSignal<ReadonlyMap<string, C>>(new Map());
  let tail: Promise<unknown> = Promise.resolve();
  // Per field, the save queued and not yet sent, which a newer choice for the
  // field replaces.
  const waiting = new Map<string, Queued<C>>();
  // Per field, the number of its latest choice: only that one's save ends it.
  const latest = new Map<string, number>();
  let made = 0;

  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const next = tail.then(job);
    tail = next.catch(() => undefined);
    return next;
  };
  const queue =
    options.queue ?? ((_change: C, job: () => Promise<void>) => run(job));

  const settle = (key: string, number: number) => {
    if (latest.get(key) !== number) return;
    latest.delete(key);
    setChosen(current => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  };

  const send = async (key: string, entry: Queued<C>) => {
    if (entry.dropped) return;
    waiting.delete(key);
    try {
      const kept = await options.send(entry.change);
      for (const caller of entry.settle) caller.kept(kept);
    } catch (error) {
      for (const caller of entry.settle) caller.failed(error);
    } finally {
      settle(key, entry.number);
    }
  };

  const save = (change: C): Promise<boolean> => {
    const key = options.keyOf(change);
    const number = ++made;
    latest.set(key, number);
    // Moved to the end: the choices list in the order last made.
    setChosen(current => {
      const next = new Map(current);
      next.delete(key);
      return next.set(key, change);
    });
    const done = new Promise<boolean>((kept, failed) => {
      const entry: Queued<C> = {
        change,
        number,
        dropped: false,
        settle: [{ kept, failed }],
      };
      const replaced = waiting.get(key);
      if (replaced) {
        replaced.dropped = true;
        entry.settle.push(...replaced.settle);
      }
      waiting.set(key, entry);
      void queue(change, () => send(key, entry));
    });
    return done;
  };

  return {
    choices: () => [...chosen().values()],
    save,
    run,
  };
};
