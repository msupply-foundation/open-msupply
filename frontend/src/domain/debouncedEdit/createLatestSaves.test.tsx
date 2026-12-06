import { createRoot } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { createLatestSaves } from './createLatestSaves';
import { createSaveQueue } from './createSaveQueue';

/*
 * Saves made straight from a screen's fields show the latest choice at once,
 * and the latest choice is what is saved. The tender page uses it
 * (spec/procurement ui-surface S1 › saving, OMS-REG-PRCM-10.26, .27). A .tsx
 * suite so it runs in the `solid` vitest project, whose browser resolve
 * conditions make signals track.
 */

/** A save the test answers by hand. */
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => {
    resolve = yes;
  });
  return { promise, resolve };
};

/** Lets queued saves start and settle. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

type Change = { field: string; value: string };

/** Saves whose every send the test answers by hand, in the order sent. */
const harness = () => {
  const sent: { change: Change; answer: (kept: boolean) => void }[] = [];
  const saves = createRoot(() =>
    createLatestSaves<Change>({
      keyOf: change => change.field,
      send: change => {
        const answer = deferred<boolean>();
        sent.push({ change, answer: answer.resolve });
        return answer.promise;
      },
    })
  );
  const shown = (field: string) =>
    saves.choices().find(change => change.field === field)?.value;
  return { saves, sent, shown };
};

describe('createLatestSaves', () => {
  it('shows a choice at once, before the server answers, until its save is kept (.24)', async () => {
    const { saves, sent, shown } = harness();
    const done = saves.save({ field: 'term', value: 'ONE_OFF' });
    expect(shown('term')).toBe('ONE_OFF');
    await settle();
    expect(sent.map(s => s.change.value)).toEqual(['ONE_OFF']);
    sent[0].answer(true);
    await expect(done).resolves.toBe(true);
    expect(shown('term')).toBeUndefined();
  });

  it('sends only the latest of the choices made while a save is going in, and shows it the whole time (.24)', async () => {
    const { saves, sent, shown } = harness();
    const first = saves.save({ field: 'term', value: 'ONE_OFF' });
    await settle();
    const second = saves.save({ field: 'term', value: 'CONTRACT_PERIOD' });
    expect(shown('term')).toBe('CONTRACT_PERIOD');
    const third = saves.save({ field: 'term', value: 'CONTRACT_END_DATE' });
    expect(shown('term')).toBe('CONTRACT_END_DATE');

    // The first save's answer doesn't take the field back to its choice.
    sent[0].answer(true);
    await expect(first).resolves.toBe(true);
    expect(shown('term')).toBe('CONTRACT_END_DATE');
    await settle();
    // The second choice was replaced before it was sent.
    expect(sent.map(s => s.change.value)).toEqual([
      'ONE_OFF',
      'CONTRACT_END_DATE',
    ]);
    sent[1].answer(true);
    await expect(second).resolves.toBe(true);
    await expect(third).resolves.toBe(true);
    expect(shown('term')).toBeUndefined();
  });

  it('keeps a newer choice on show when an older save of the field is refused', async () => {
    const { saves, sent, shown } = harness();
    const first = saves.save({ field: 'term', value: 'ONE_OFF' });
    await settle();
    saves.save({ field: 'term', value: 'CONTRACT_PERIOD' });
    sent[0].answer(false);
    await expect(first).resolves.toBe(false);
    expect(shown('term')).toBe('CONTRACT_PERIOD');
  });

  it('drops the choice when its save is not kept, so the field shows the saved value again (.25)', async () => {
    const { saves, sent, shown } = harness();
    const done = saves.save({ field: 'incoterm', value: 'FOB' });
    await settle();
    sent[0].answer(false);
    await expect(done).resolves.toBe(false);
    expect(shown('incoterm')).toBeUndefined();
  });

  it('drops the choice when the save throws, and counts it as not kept (.25)', async () => {
    const failure = new Error('offline');
    const saves = createRoot(() =>
      createLatestSaves<Change>({
        keyOf: change => change.field,
        send: () => Promise.reject(failure),
      })
    );
    await expect(saves.save({ field: 'term', value: 'ONE_OFF' })).rejects.toBe(
      failure
    );
    expect(saves.choices()).toEqual([]);
    // The queue goes on: a later save still runs.
    await expect(saves.run(async () => 'next')).resolves.toBe('next');
  });

  it('runs saves of different fields one after another, in the order made, each shown until its own save settles', async () => {
    const { saves, sent, shown } = harness();
    saves.save({ field: 'term', value: 'ONE_OFF' });
    saves.save({ field: 'incoterm', value: 'FOB' });
    await settle();
    expect(sent.map(s => s.change.field)).toEqual(['term']);
    expect(shown('incoterm')).toBe('FOB');
    sent[0].answer(true);
    await settle();
    expect(shown('term')).toBeUndefined();
    expect(shown('incoterm')).toBe('FOB');
    expect(sent.map(s => s.change.field)).toEqual(['term', 'incoterm']);
    sent[1].answer(true);
    await settle();
    expect(saves.choices()).toEqual([]);
  });

  it('queues a replaced choice last, so saves of fields that touch each other go in the order they show', async () => {
    const { saves, sent } = harness();
    saves.save({ field: 'outcome', value: 'ACCEPTABLE' });
    await settle();
    saves.save({ field: 'preferred', value: 'true' });
    saves.save({ field: 'outcome', value: 'DISQUALIFIED' });
    // The preferred mark again: its queued change is dropped and queued after
    // the outcome, as it was made after it.
    saves.save({ field: 'preferred', value: 'false' });
    expect(saves.choices().map(c => c.field)).toEqual(['outcome', 'preferred']);
    for (let i = 0; i < 3; i++) {
      sent[i].answer(true);
      await settle();
    }
    expect(sent.map(s => `${s.change.field}=${s.change.value}`)).toEqual([
      'outcome=ACCEPTABLE',
      'outcome=DISQUALIFIED',
      'preferred=false',
    ]);
    expect(saves.choices()).toEqual([]);
  });

  it("runs each save in its lane of the screen's own queue when given one", async () => {
    const queued: string[] = [];
    const lanes = createSaveQueue();
    const queue = <T,>(lane: string, job: () => Promise<T>) => {
      queued.push(lane);
      return lanes(lane, job);
    };
    const saves = createRoot(() =>
      createLatestSaves<Change & { line: string }>({
        keyOf: change => `${change.line}:${change.field}`,
        send: async () => true,
        queue,
        laneOf: change => change.line,
      })
    );
    await saves.save({ line: 'L1', field: 'rank', value: '2' });
    await saves.save({ line: 'L2', field: 'rank', value: '1' });
    expect(queued).toEqual(['L1', 'L2']);
  });

  it("queues other work in the screen's own queue, behind the saves in its lane", async () => {
    const lanes = createSaveQueue();
    const sent: { line: string; answer: (kept: boolean) => void }[] = [];
    const saves = createRoot(() =>
      createLatestSaves<Change & { line: string }>({
        keyOf: change => `${change.line}:${change.field}`,
        send: change =>
          new Promise<boolean>(answer => {
            sent.push({ line: change.line, answer });
          }),
        queue: lanes,
        laneOf: change => change.line,
      })
    );
    saves.save({ line: 'L1', field: 'rank', value: '2' });
    const order: string[] = [];
    const sameLine = saves.run(async () => {
      order.push('L1 note');
    }, 'L1');
    const otherLine = saves.run(async () => {
      order.push('L2 note');
    }, 'L2');
    await otherLine;
    expect(order).toEqual(['L2 note']);
    sent[0].answer(true);
    await sameLine;
    expect(order).toEqual(['L2 note', 'L1 note']);
  });

  it('queues other work behind the saves already made', async () => {
    const { saves, sent } = harness();
    saves.save({ field: 'term', value: 'ONE_OFF' });
    const order: string[] = [];
    const work = saves.run(async () => {
      order.push('window');
      return true;
    });
    await settle();
    expect(order).toEqual([]);
    sent[0].answer(true);
    await expect(work).resolves.toBe(true);
    expect(order).toEqual(['window']);
  });
});
