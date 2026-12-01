/**
 * Runs the jobs given for one key one after another, in the order given, each
 * starting when the one before has settled (whether it succeeded or not).
 * Jobs for other keys do not wait.
 *
 * The line page keys it by line, not by quote: every save there answers with
 * the whole line, every quote's rank as it then stands, and a rank given to
 * one quote moves another's. So a save of any quote (a press, a comment, a
 * rank, an adjustment) or of the line (the note, Rank cheapest first) waits
 * for the line's save in flight, and works out its change from the line as
 * that save left it: no press is lost, and no answer is merged out of turn.
 */
export const createSaveQueue = () => {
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
