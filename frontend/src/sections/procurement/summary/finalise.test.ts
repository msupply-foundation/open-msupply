import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type { FinaliseTenderResult } from '../tender.generated';
import {
  canFinalise,
  canSubmitFinalise,
  finaliseInput,
  finaliseTender,
  finalisedSummary,
  needsExplanation,
  reasonOptions,
  showsNoPurchaseOrderWarning,
  type FinaliseReason,
} from './finalise';

// The finaliseTender mutation's answer, as the server gives it.
let answer: GraphqlResult<FinaliseTenderResult> | undefined;
const sent: unknown[] = [];
vi.mock('@/api/graphql', async importOriginal => {
  const actual = await importOriginal<typeof import('@/api/graphql')>();
  return {
    ...actual,
    graphqlFetch: (_document: unknown, variables: unknown) => {
      sent.push(variables);
      if (!answer) throw new Error('no stubbed answer');
      return Promise.resolve(answer);
    },
  };
});

beforeEach(() => {
  answer = undefined;
  sent.length = 0;
});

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

const BEFORE_FINALISED = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
] as const;

describe('OMS-REG-PRCM-02.14 a tender can be finalised at every status before Finalised', () => {
  it('offers Finalise, to a user who can create and edit tenders, at every status before Finalised', () => {
    for (const status of BEFORE_FINALISED) {
      expect(canFinalise(status, true)).toBe(true);
      expect(canFinalise(status, false)).toBe(false);
    }
  });

  it('offers no Finalise at Finalised', () => {
    expect(canFinalise('FINALISED', true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-08.2 finalising with a reason moves the tender to Finalised', () => {
  it('sends the reason and reports the tender finalised', async () => {
    answer = {
      kind: 'success',
      data: {
        finaliseTender: {
          __typename: 'TenderNode',
          id: 't1',
          status: 'FINALISED',
        },
      },
    };
    const result = await finaliseTender(
      'store-1',
      finaliseInput('t1', { reason: 'DID_NOT_PROGRESS', explanation: '' })
    );
    expect(result).toEqual({ kind: 'finalised' });
    expect(sent).toEqual([
      {
        storeId: 'store-1',
        input: { id: 't1', reason: 'DID_NOT_PROGRESS', comment: null },
      },
    ]);
  });
});

describe('OMS-REG-PRCM-03.2 taking an action that is disabled at the tender status is rejected', () => {
  it("shows the server's rejection in the window when the tender is already finalised", async () => {
    answer = {
      kind: 'success',
      data: {
        finaliseTender: {
          __typename: 'FinaliseTenderError',
          error: {
            __typename: 'TenderAlreadyFinalised',
            description: 'The tender is already finalised',
          },
        },
      },
    };
    expect(
      await finaliseTender(
        'store-1',
        finaliseInput('t1', { reason: 'OTHER', explanation: 'Again' })
      )
    ).toEqual({ kind: 'rejected', message: 'The tender is already finalised' });
  });
});

const FINALISED = {
  status: 'FINALISED' as const,
  finaliseReason: 'WITHDRAWN' as const,
  finaliseComment: null,
  finalisedDatetime: '2026-11-10T09:30:00Z',
};

describe('OMS-REG-PRCM-08.3 a finalised tender shows the reason it was finalised with', () => {
  it('shows the reason in words and when it was finalised', () => {
    expect(finalisedSummary(FINALISED)).toEqual({
      reason: 'label.finalise-reason-withdrawn',
      finalisedDatetime: '2026-11-10T09:30:00Z',
    });
  });

  it('shows nothing in place of Finalise before the tender is finalised', () => {
    expect(finalisedSummary({ ...FINALISED, status: 'ADVERTISED' })).toBe(
      undefined
    );
  });
});

describe('OMS-REG-PRCM-08.13 a tender finalised with Other shows its explanation', () => {
  it('shows Other with the explanation given', () => {
    expect(
      finalisedSummary({
        ...FINALISED,
        finaliseReason: 'OTHER',
        finaliseComment: 'Funding moved to next year',
      })
    ).toMatchObject({
      reason: 'label.other',
      explanation: 'Funding moved to next year',
    });
  });

  it('shows no explanation for a reason without one', () => {
    expect(finalisedSummary(FINALISED)).not.toHaveProperty('explanation');
  });

  it('shows no explanation for a reason other than Other, even if a comment is held', () => {
    expect(
      finalisedSummary({ ...FINALISED, finaliseComment: 'A stray comment' })
    ).not.toHaveProperty('explanation');
  });
});
