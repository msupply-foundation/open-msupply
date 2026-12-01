import { describe, expect, it } from 'vitest';
import { createTenderInput, newTenderPath } from './createTender';

describe('OMS-REG-PRCM-OVW-02.1–.4/.6 — what is sent', () => {
  it('sends the sourcing, description and method of a competitive tender', () => {
    expect(
      createTenderInput('id-1', { description: ' Dental ', method: 'RFQ' })
    ).toEqual({
      id: 'id-1',
      description: 'Dental',
      sourcingType: 'COMPETITIVE',
      method: 'RFQ',
    });
  });

  it('sends Direct contracting as the sourcing type, with no method', () => {
    expect(
      createTenderInput('id-2', {
        description: 'Dental',
        method: 'DIRECT_CONTRACTING',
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
