import { describe, expect, it } from 'vitest';
import { savedLine } from './judging';
import { createSaveQueue } from '@/domain/debouncedEdit';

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

/*
 * The line page's saves of one line, keyed by line (EvaluateLine › queueSave):
 * a fake server that ranks as the real one does, answering with every rank on
 * the line, and a page that merges each answer as it lands (savedLine). The
 * first answer is held back, as R2 did on the stack in PR #2326's round 1.
 */
describe('OMS-REG-PRCM-EVL-05.6 ranks given on two quotes of a line show as the server left them', () => {
  type Ranked = { id: string; quotes: { id: string; rank: number }[] };
  const startLine = (): Ranked => ({
    id: 'l1',
    quotes: [
      { id: 'baltimor', rank: 2 },
      { id: 'banner', rank: 3 },
      { id: 'bayer', rank: 1 },
      { id: 'camelbak', rank: 4 },
    ],
  });
  /** The server: a rank by hand swaps with the quote that held the place. */
  const server = () => {
    let line = startLine();
    return {
      rank: (id: string, rank: number): Ranked => {
        const from = line.quotes.find(q => q.id === id)!.rank;
        line = {
          ...line,
          quotes: line.quotes.map(q =>
            q.id === id
              ? { ...q, rank }
              : q.rank === rank
                ? { ...q, rank: from }
                : q
          ),
        };
        return structuredClone(line);
      },
      line: () => line,
    };
  };
  const ranks = (line: Ranked | undefined) =>
    Object.fromEntries((line?.quotes ?? []).map(q => [q.id, q.rank]));

  it("applies the line's saves in the order sent, though the first answer is held back", async () => {
    const queue = createSaveQueue();
    const backend = server();
    let shown: Ranked | undefined = startLine();
    const held = deferred();
    // Camelbak to 1, its answer held back; then Baltimor to 1.
    const first = queue(shown.id, async () => {
      const answer = backend.rank('camelbak', 1);
      await held.promise;
      shown = savedLine(shown, answer) ?? shown;
    });
    const second = queue(shown.id, async () => {
      const answer = backend.rank('baltimor', 1);
      shown = savedLine(shown, answer) ?? shown;
    });
    await Promise.resolve();
    held.resolve();
    await Promise.all([first, second]);
    expect(ranks(shown)).toEqual(ranks(backend.line()));
    expect(ranks(shown)).toEqual({
      baltimor: 1,
      banner: 3,
      bayer: 4,
      camelbak: 2,
    });
  });

  it('merges no answer into a line the user has paged on from', () => {
    const answer = startLine();
    const other = { ...startLine(), id: 'l2' };
    expect(savedLine(other, answer)).toBeUndefined();
    expect(savedLine(undefined, answer)).toBeUndefined();
  });
});
