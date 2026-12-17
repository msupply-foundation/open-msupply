import { createMemo, createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDeadlineClock,
  MAX_TIMER_MS,
  msUntilDeadline,
} from './deadlineClock';
import { deadlinePassed } from './invitedSuppliers';

/*
 * The Source tab's clock (spec/procurement/hsh ui-surface H2): what depends
 * on the response deadline changes when it passes with the tab open, for
 * the passed-deadline warning and greyed-out Upload (OMS-REG-PRCM-HSH-03.38).
 */

const NOW = new Date('2026-12-08T10:00:00Z');
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

describe('msUntilDeadline', () => {
  it('waits until just past the deadline', () => {
    expect(msUntilDeadline(at(5_000), NOW)).toBe(5_001);
  });

  it('waits for nothing with no deadline, or one already passed', () => {
    expect(msUntilDeadline(null, NOW)).toBeUndefined();
    expect(msUntilDeadline(undefined, NOW)).toBeUndefined();
    expect(msUntilDeadline(at(-1), NOW)).toBeUndefined();
  });

  it('waits for nothing when the deadline is further off than a timer can wait', () => {
    expect(msUntilDeadline(at(MAX_TIMER_MS), NOW)).toBeUndefined();
    expect(msUntilDeadline(at(MAX_TIMER_MS - 1), NOW)).toBe(MAX_TIMER_MS);
  });
});

describe('OMS-REG-PRCM-HSH-03.38 the deadline passing with the tab open', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('turns a read of whether the deadline has passed at the deadline', () => {
    const { passed, dispose } = createRoot(dispose => {
      const clock = createDeadlineClock(() => at(60_000));
      const passed = createMemo(() => deadlinePassed(at(60_000), clock()));
      return { passed, dispose };
    });
    expect(passed()).toBe(false);
    vi.advanceTimersByTime(59_999);
    expect(passed()).toBe(false);
    vi.advanceTimersByTime(2);
    expect(passed()).toBe(true);
    dispose();
  });

  it('follows a deadline that changes, and drops the old timer', () => {
    const { passed, setDeadline, dispose } = createRoot(dispose => {
      const [deadline, setDeadline] = createSignal<string | null>(at(60_000));
      const clock = createDeadlineClock(deadline);
      const passed = createMemo(() => deadlinePassed(deadline(), clock()));
      return { passed, setDeadline, dispose };
    });
    setDeadline(at(120_000));
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(60_001);
    expect(passed()).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(passed()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    dispose();
  });

  it('stops its timer when the page closes', () => {
    const dispose = createRoot(dispose => {
      createDeadlineClock(() => at(60_000));
      return dispose;
    });
    expect(vi.getTimerCount()).toBe(1);
    dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
