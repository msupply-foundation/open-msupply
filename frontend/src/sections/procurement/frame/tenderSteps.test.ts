import { describe, expect, it } from 'vitest';
import {
  STEP_KEYS,
  currentStep,
  openingTab,
  resolveTab,
  showsLogTab,
  stepMark,
  tabSearch,
  type StepKey,
  type TenderStatus,
} from './tenderSteps';

const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

const marks = (status: TenderStatus) =>
  Object.fromEntries(STEP_KEYS.map(step => [step, stepMark(step, status)]));

describe('OMS-REG-PRCM-02.1 a new tender is at Planning, its current step Plan', () => {
  it('marks Plan current and the rest not started', () => {
    expect(currentStep('PLANNING')).toBe('plan');
    expect(marks('PLANNING')).toEqual({
      plan: 'current',
      items: 'notStarted',
      source: 'notStarted',
      evaluate: 'notStarted',
      award: 'notStarted',
      purchase: 'notStarted',
    });
  });
});

describe('S1 current step by status (all seven)', () => {
  it.each<[TenderStatus, StepKey | undefined]>([
    ['PLANNING', 'plan'],
    ['CONFIRMED', 'source'],
    ['ADVERTISED', 'source'],
    ['RESPONSES_RECEIVED', 'source'],
    ['EVALUATION', 'evaluate'],
    ['NEGOTIATION_AND_AWARD', 'award'],
    ['FINALISED', undefined],
  ])('%s -> %s', (status, expected) => {
    expect(currentStep(status)).toBe(expected);
  });

  it('marks the steps before the current one done and those after not started', () => {
    expect(marks('CONFIRMED')).toEqual({
      plan: 'done',
      items: 'done',
      source: 'current',
      evaluate: 'notStarted',
      award: 'notStarted',
      purchase: 'notStarted',
    });
    expect(marks('EVALUATION')).toMatchObject({
      source: 'done',
      evaluate: 'current',
      award: 'notStarted',
    });
    // The Negotiation & Award current step is a VERIFY; the table says Award.
    expect(marks('NEGOTIATION_AND_AWARD')).toMatchObject({
      evaluate: 'done',
      award: 'current',
      purchase: 'notStarted',
    });
  });

  it('marks every step done at Finalised', () => {
    expect(Object.values(marks('FINALISED'))).toEqual(
      STEP_KEYS.map(() => 'done')
    );
  });

  it('gives each status at most one current step', () => {
    for (const status of STATUSES) {
      const current = Object.values(marks(status)).filter(
        mark => mark === 'current'
      );
      expect(current.length).toBe(status === 'FINALISED' ? 0 : 1);
    }
  });
});

describe('S1 a tender opens on its current step, Summary once finalised', () => {
  it.each<[TenderStatus, string]>([
    ['PLANNING', 'plan'],
    ['CONFIRMED', 'source'],
    ['ADVERTISED', 'source'],
    ['RESPONSES_RECEIVED', 'source'],
    ['EVALUATION', 'evaluate'],
    ['NEGOTIATION_AND_AWARD', 'award'],
    ['FINALISED', 'summary'],
  ])('%s opens on %s', (status, tab) => {
    expect(openingTab(status)).toBe(tab);
    expect(resolveTab(undefined, status, true)).toBe(tab);
  });
});

describe('S1 the open tab is kept in the address, and every tab can be opened', () => {
  it('opens the tab named in ?tab= whatever its mark', () => {
    expect(resolveTab('items', 'PLANNING', true)).toBe('items');
    expect(resolveTab('purchase', 'PLANNING', false)).toBe('purchase');
    expect(resolveTab('summary', 'PLANNING', false)).toBe('summary');
  });

  it('falls back to the opening tab for an unknown value', () => {
    expect(resolveTab('nonsense', 'EVALUATION', true)).toBe('evaluate');
  });
});

describe('OMS-REG-PRCM-SRC-04.4 only a gap link opens a tab with its gaps listed', () => {
  it('drops the gap link\'s ?gaps=1 when a tab is picked on the stepper', () => {
    expect(tabSearch('items')).toEqual({ tab: 'items', gaps: undefined });
    expect('gaps' in tabSearch('plan')).toBe(true);
  });
});

describe('OMS-REG-PRCM-05 the Log tab is shown only with the view-the-log ability', () => {
  it('gates the tab on the permission', () => {
    expect(showsLogTab(true)).toBe(true);
    expect(showsLogTab(false)).toBe(false);
  });

  it('does not open Log by address for a user without the ability', () => {
    expect(resolveTab('log', 'PLANNING', true)).toBe('log');
    expect(resolveTab('log', 'PLANNING', false)).toBe('plan');
    expect(resolveTab('log', 'FINALISED', false)).toBe('summary');
  });
});
