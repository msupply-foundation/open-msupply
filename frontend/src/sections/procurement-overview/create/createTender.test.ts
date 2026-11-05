import { describe, expect, it } from 'vitest';
import {
  EMPTY_CREATE_FORM,
  canCreateTender,
  createTenderInput,
  newTenderPath,
} from './createTender';

describe('OMS-REG-PRCM-OVW-02.8 — method is required for a competitive tender', () => {
  it('opens with Competitive chosen, no method, and Create disabled', () => {
    expect(EMPTY_CREATE_FORM).toEqual({
      description: '',
      sourcing: 'COMPETITIVE',
      method: '',
    });
    expect(canCreateTender(EMPTY_CREATE_FORM)).toBe(false);
  });

  it('stays disabled with a description but no method, and opens once one is chosen', () => {
    const described = { ...EMPTY_CREATE_FORM, description: 'Dental' };
    expect(canCreateTender(described)).toBe(false);
    expect(canCreateTender({ ...described, method: 'RFT' })).toBe(true);
  });

  it('needs no method for direct contracting', () => {
    expect(
      canCreateTender({
        description: 'Dental',
        sourcing: 'DIRECT_CONTRACTING',
        method: '',
      })
    ).toBe(true);
  });
});

describe('OMS-REG-PRCM-OVW-02.9 — description is required', () => {
  it('is disabled without a description, or with only spaces', () => {
    expect(
      canCreateTender({
        description: '',
        sourcing: 'DIRECT_CONTRACTING',
        method: '',
      })
    ).toBe(false);
    expect(
      canCreateTender({
        description: '   ',
        sourcing: 'COMPETITIVE',
        method: 'RFQ',
      })
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-OVW-02.1–.4/.6 — what is sent', () => {
  it('sends the sourcing, description and method of a competitive tender', () => {
    expect(
      createTenderInput('id-1', {
        description: ' Dental ',
        sourcing: 'COMPETITIVE',
        method: 'RFQ',
      })
    ).toEqual({
      id: 'id-1',
      description: 'Dental',
      sourcingType: 'COMPETITIVE',
      method: 'RFQ',
    });
  });

  it('sends no method for direct contracting', () => {
    expect(
      createTenderInput('id-2', {
        description: 'Dental',
        sourcing: 'DIRECT_CONTRACTING',
        method: 'RFT',
      })
    ).toEqual({
      id: 'id-2',
      description: 'Dental',
      sourcingType: 'DIRECT_CONTRACTING',
      method: null,
    });
  });
});

describe('OMS-REG-PRCM-OVW-02.11 — after creating', () => {
  it('opens the new tender on its Plan step', () => {
    expect(newTenderPath('store-1', 'tender-9')).toBe(
      '/store-1/replenishment/procurement/tender-9?tab=plan'
    );
  });
});
