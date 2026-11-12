/**
 * Runs the jobs given for one key one after another, in the order given, each
 * starting when the one before has settled (whether it succeeded or not).
 * The line page keys it by quote: a press or a comment left while an earlier
 * save of the same quote is in flight waits for it, and works out its change
 * from the quote as that save left it, so no press is lost. Jobs for other
 * keys do not wait.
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
