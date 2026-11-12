import { describe, expect, it } from 'vitest';
import { createSaveQueue } from './saveQueue';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(done => (resolve = done));
  return { promise, resolve };
};

describe('OMS-REG-PRCM-EVL-04.21 a comment saved while a press is pending, and the reverse', () => {
  it('runs a second save of a quote only once the first has answered (no press is dropped)', async () => {
    const queue = createSaveQueue();
    const log: string[] = [];
    const first = deferred();
    const a = queue('q1', async () => {
      log.push('comment start');
      await first.promise;
      log.push('comment end');
    });
    const b = queue('q1', async () => {
      log.push('press start');
    });
    await Promise.resolve();
    expect(log).toEqual(['comment start']);
    first.resolve();
    await Promise.all([a, b]);
    expect(log).toEqual(['comment start', 'comment end', 'press start']);
  });

  it('reads what the earlier save left when the later one starts', async () => {
    const queue = createSaveQueue();
    let outcome = 'DISQUALIFIED';
    const first = deferred();
    void queue('q1', async () => {
      await first.promise;
      outcome = 'DISQUALIFIED (comment saved)';
    });
    let seen = '';
    const press = queue('q1', async () => {
      seen = outcome;
    });
    first.resolve();
    await press;
    expect(seen).toBe('DISQUALIFIED (comment saved)');
  });

  it('does not make another quote wait', async () => {
    const queue = createSaveQueue();
    const hold = deferred();
    void queue('q1', () => hold.promise);
    let ran = false;
    await queue('q2', async () => {
      ran = true;
    });
    expect(ran).toBe(true);
    hold.resolve();
  });

  it('carries on after a save that failed', async () => {
    const queue = createSaveQueue();
    const failed = queue('q1', async () => {
      throw new Error('network');
    });
    await expect(failed).rejects.toThrow('network');
    expect(await queue('q1', async () => 'ok')).toBe('ok');
  });
});
