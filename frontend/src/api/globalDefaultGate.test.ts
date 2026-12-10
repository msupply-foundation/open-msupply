import { describe, expect, it } from 'vitest';
import { globalDefaultGate } from './globalDefaultGate';

// Save as default for all stores (ui-standards › tables;
// OMS-REG-IMM-01.81).
describe('Save as default for all stores', () => {
  const REASON = "You don't have permission to edit central data";

  it('is not offered off the central server, whoever is signed in', () => {
    expect(globalDefaultGate(false, REASON)).toEqual({
      offered: false,
      reason: undefined,
      canSave: false,
    });
    expect(globalDefaultGate(false, undefined).offered).toBe(false);
  });

  it('is offered with the reason on the central server without the permission', () => {
    expect(globalDefaultGate(true, REASON)).toEqual({
      offered: true,
      reason: REASON,
      canSave: false,
    });
  });

  it('is offered with no reason on the central server with the permission', () => {
    expect(globalDefaultGate(true, undefined)).toEqual({
      offered: true,
      reason: undefined,
      canSave: true,
    });
  });
});
