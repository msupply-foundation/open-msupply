/**
 * Runs `job` in turn with the jobs given for the same key before it.
 */
export type SaveQueue = <T>(key: string, job: () => Promise<T>) => Promise<T>;

/**
 * Runs the jobs given for one key one after another, in the order given, each
 * starting when the one before has settled (whether it succeeded or not).
 * Jobs for other keys do not wait.
 *
 * For saves that must not overlap: each answer is merged in the order the
 * saves were sent, and a save that works out its change from what the one
 * before left starts only once that one has answered. createLatestSaves runs
 * its saves on one of these.
 *
 * The tender Evaluate line keys it by line, not by quote: every save there
 * answers with the whole line, every quote's rank as it then stands, and a
 * rank given to one quote moves another's. So a save of any quote (a press, a
 * comment, a rank, an adjustment) or of the line (the note, Rank cheapest
 * first) waits for the line's save in flight, and works out its change from
 * the line as that save left it: no press is lost, and no answer is merged
 * out of turn.
 */
export const createSaveQueue = (): SaveQueue => {
  const tails = new Map<string, Promise<unknown>>();
  return <T>(key: string, job: () => Promise<T>): Promise<T> => {
    const run = (tails.get(key) ?? Promise.resolve()).then(job);
    const tail = run.catch(() => undefined);
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  };
};
