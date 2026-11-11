import { describe, expect, it } from 'vitest';
import { createEffect, createRoot, createSignal } from 'solid-js';
import { createStepFlags } from './TenderPageContext';
import { stepDef, visibleFlag } from './stepFlags';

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

  it('puts the note on the step tab, or the count without one', () => {
    expect(stepDef('current', { count: 2, note: 'Plan · 2 to fix' })).toEqual({
      mark: 'current',
      attention: 'Plan · 2 to fix',
    });
    expect(stepDef('current', { count: 3 })).toEqual({
      mark: 'current',
      attention: '3',
    });
    expect(stepDef('done', undefined)).toEqual({ mark: 'done' });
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
