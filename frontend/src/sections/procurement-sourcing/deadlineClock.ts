import { createEffect, createSignal, onCleanup } from 'solid-js';

/**
 * The longest delay a browser timer waits (2^31 − 1 ms, about 24.8 days).
 * A longer delay overflows and fires at once.
 */
export const MAX_TIMER_MS = 2_147_483_647;

/**
 * How long until the deadline has passed, or `undefined` when there is
 * nothing to wait for: no deadline, one already passed, or one further off
 * than a timer can wait. A deadline has passed once the clock is beyond it
 * (`deadlinePassed`), so the wait runs a millisecond past it.
 */
export const msUntilDeadline = (
  deadline: string | null | undefined,
  now: Date
): number | undefined => {
  if (!deadline) return undefined;
  const wait = new Date(deadline).getTime() - now.getTime() + 1;
  return wait > 0 && wait <= MAX_TIMER_MS ? wait : undefined;
};

/**
 * The time, as a reactive read that changes the moment `deadline` passes, so
 * whatever depends on the deadline (the stage, Upload, Download bids, the
 * dates card) updates while the page is open, without polling. One timer,
 * set for the deadline. When it fires the clock re-reads, and if the timer
 * fired early it is set again for what is left.
 */
export const createDeadlineClock = (
  deadline: () => string | null | undefined
): (() => Date) => {
  const [tick, setTick] = createSignal(0);
  createEffect(() => {
    tick();
    const wait = msUntilDeadline(deadline(), new Date());
    if (wait === undefined) return;
    const timer = setTimeout(() => setTick(n => n + 1), wait);
    onCleanup(() => clearTimeout(timer));
  });
  // eslint-disable-next-line solid/reactivity -- an accessor, read in the caller's tracked scopes
  return () => {
    tick();
    return new Date();
  };
};
