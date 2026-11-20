import { describe, expect, it } from 'vitest';
import { createEffect, createRoot, createSignal } from 'solid-js';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { createStepFlags, createStepsDone } from './TenderPageContext';
import { finishedStep, stepDef, visibleFlag } from './stepFlags';

setDictionaries({ en: commonEn });
setLocale('en');

describe('S1 a step is flagged during Planning, with a note saying what to fix', () => {
  it('shows a flag at Planning and at no other status', () => {
    const flag = { count: 2, note: 'Plan · 2 to fix' };
    expect(visibleFlag(flag, 'PLANNING')).toEqual(flag);
    for (const status of [
      'CONFIRMED',
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
      'FINALISED',
    ] as const) {
      expect(visibleFlag(flag, status)).toBeUndefined();
    }
  });

  it('puts the note on the step tab in full, and the "!" on the strip', () => {
    expect(
      stepDef('current', { count: 1, note: 'Incoterm not filled in' })
    ).toEqual({
      mark: 'current',
      attention: 'Incoterm not filled in',
      flagged: true,
    });
    expect(stepDef('current', { count: 3 })).toEqual({
      mark: 'current',
      attention: '3',
      flagged: true,
    });
    expect(stepDef('done', undefined)).toEqual({ mark: 'done' });
  });

  it('leaves the "!" off the open step, keeping its note for hover and screen readers', () => {
    const flag = { count: 1, note: 'Incoterm not filled in' };
    expect(stepDef('current', flag, false, true)).toEqual({
      mark: 'current',
      attention: 'Incoterm not filled in',
    });
    // Another page open: the "!" is back.
    expect(stepDef('current', flag, false, false).flagged).toBe(true);
  });
});

describe('S1 a step whose work is done is ticked while planning', () => {
  it('ticks a done step at Planning only: from Confirmed on, the marks decide', () => {
    expect(finishedStep(true, 'PLANNING')).toBe(true);
    expect(finishedStep(false, 'PLANNING')).toBe(false);
    expect(finishedStep(undefined, 'PLANNING')).toBe(false);
    expect(finishedStep(true, 'CONFIRMED')).toBe(false);
    expect(stepDef('current', undefined, true)).toEqual({
      mark: 'current',
      finished: true,
    });
  });

  it('can tick a later step while an earlier one is not', () => {
    expect(stepDef('notStarted', undefined, true).finished).toBe(true);
    expect(stepDef('current', undefined, false).finished).toBeUndefined();
  });

  it("keeps each step's done state, and clears them for another tender", () => {
    createRoot(dispose => {
      const { stepsDone, setStepDone, clearStepsDone } = createStepsDone();
      setStepDone('items', true);
      setStepDone('plan', false);
      expect(stepsDone()).toEqual({ items: true, plan: false });
      setStepDone('plan', true);
      expect(stepsDone()).toEqual({ items: true, plan: true });
      clearStepsDone();
      expect(stepsDone()).toEqual({});
      dispose();
    });
  });
});

describe('the page context sets and clears a step flag', () => {
  it('holds a set flag and drops it when cleared', () => {
    createRoot(dispose => {
      const { stepFlags, setStepFlag } = createStepFlags();
      setStepFlag('plan', { count: 1, note: 'one' });
      expect(stepFlags().plan).toEqual({ count: 1, note: 'one' });
      setStepFlag('plan', undefined);
      expect(stepFlags().plan).toBeUndefined();
      dispose();
    });
  });

  it('changes nothing for an equal flag', () => {
    createRoot(dispose => {
      const { stepFlags, setStepFlag } = createStepFlags();
      setStepFlag('plan', { count: 1, note: 'one' });
      const before = stepFlags();
      setStepFlag('plan', { count: 1, note: 'one' });
      expect(stepFlags()).toBe(before);
      setStepFlag('items', undefined);
      expect(stepFlags()).toBe(before);
      dispose();
    });
  });

  it('does not re-run the effect that sets a flag when another flag changes', () => {
    const { setStepFlag } = createStepFlags();
    const [plan, setPlan] = createSignal(1);
    let runs = 0;
    const dispose = createRoot(dispose => {
      createEffect(() => {
        runs += 1;
        setStepFlag('plan', { count: plan() });
      });
      return dispose;
    });
    expect(runs).toBe(1);
    setStepFlag('source', { count: 1 });
    setStepFlag('source', undefined);
    expect(runs).toBe(1);
    setPlan(2);
    expect(runs).toBe(2);
    dispose();
  });
});
