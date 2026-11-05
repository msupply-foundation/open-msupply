import { describe, expect, it } from 'vitest';
import {
  canFinalise,
  canSubmitFinalise,
  finaliseInput,
  needsExplanation,
  reasonOptions,
  showsNoPurchaseOrderWarning,
  type FinaliseReason,
} from './finalise';

const PLANNING_REASONS: FinaliseReason[] = ['DID_NOT_PROGRESS', 'OTHER'];
const ADVERTISED_REASONS: FinaliseReason[] = [
  'WITHDRAWN',
  'NO_QUOTES_RECEIVED',
  'OTHER',
];

describe('OMS-REG-PRCM-08.4 only the reasons for the tender status are offered', () => {
  it('offers exactly the reasons the node gives, in its order', () => {
    expect(reasonOptions(PLANNING_REASONS).map(o => o.value)).toEqual(
      PLANNING_REASONS
    );
    expect(reasonOptions(ADVERTISED_REASONS).map(o => o.value)).toEqual(
      ADVERTISED_REASONS
    );
  });

  it('offers none once finalised', () => {
    expect(reasonOptions([])).toEqual([]);
  });

  it('refuses a reason the node did not offer', () => {
    expect(
      canSubmitFinalise(
        { reason: 'WITHDRAWN', explanation: '' },
        PLANNING_REASONS
      )
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-08.1 finalising needs a reason', () => {
  it('disables Finalise until a reason is chosen', () => {
    expect(
      canSubmitFinalise(
        { reason: undefined, explanation: '' },
        PLANNING_REASONS
      )
    ).toBe(false);
    expect(
      canSubmitFinalise(
        { reason: 'DID_NOT_PROGRESS', explanation: '' },
        PLANNING_REASONS
      )
    ).toBe(true);
  });
});

describe('OMS-REG-PRCM-08.12 Other needs an explanation', () => {
  it('shows the explanation, and requires it, for Other only', () => {
    expect(needsExplanation('OTHER')).toBe(true);
    expect(needsExplanation('DID_NOT_PROGRESS')).toBe(false);
    expect(needsExplanation(undefined)).toBe(false);
  });

  it('keeps Finalise disabled for Other with a blank explanation', () => {
    for (const explanation of ['', '   ', '\n']) {
      expect(
        canSubmitFinalise({ reason: 'OTHER', explanation }, PLANNING_REASONS)
      ).toBe(false);
    }
    expect(
      canSubmitFinalise(
        { reason: 'OTHER', explanation: 'Funding withdrawn' },
        PLANNING_REASONS
      )
    ).toBe(true);
  });

  it('sends the explanation with Other and not with another reason', () => {
    expect(
      finaliseInput('t1', { reason: 'OTHER', explanation: ' Funding gone ' })
    ).toEqual({ id: 't1', reason: 'OTHER', comment: 'Funding gone' });
    expect(
      finaliseInput('t1', {
        reason: 'DID_NOT_PROGRESS',
        explanation: 'left over from Other',
      })
    ).toEqual({ id: 't1', reason: 'DID_NOT_PROGRESS', comment: null });
  });
});

describe('OMS-REG-PRCM-08.14 finalising with no purchase order raised shows a warning', () => {
  it('always shows the warning while the data model has no purchase order link', () => {
    expect(showsNoPurchaseOrderWarning()).toBe(true);
  });
});

describe('OMS-REG-PRCM-05.4 / 08.2 who sees the Finalise action, and when', () => {
  it('is shown with the create-and-edit ability at every status before Finalised', () => {
    for (const status of [
      'PLANNING',
      'CONFIRMED',
      'ADVERTISED',
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
    ] as const) {
      expect(canFinalise(status, true)).toBe(true);
      expect(canFinalise(status, false)).toBe(false);
    }
  });

  it('is not shown at Finalised', () => {
    expect(canFinalise('FINALISED', true)).toBe(false);
  });
});
