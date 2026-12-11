import { createRoot } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { createConfirmClaim } from '../buttons/createConfirmClaim';
import {
  DialogConfirmContext,
  enterTarget,
  saveTarget,
  saveUnlisted,
  type ConfirmClaim,
  type ConfirmRole,
  type DialogConfirmSlots,
} from './dialogConfirm';

/*
 * A footer button withheld for a permission (`disabledReason`) in a dialog
 * (spec/keyboard KB-E2, KB-P6). Runs without a DOM: the claims are taken
 * through the real context, and the targeting is read from them.
 */

const claimsOf = (
  buttons: { role: ConfirmRole; disabledReason?: string; disabled?: boolean }[],
  refusal?: string
) => {
  const claims = new Map<ConfirmRole, ConfirmClaim>();
  const slots: DialogConfirmSlots = {
    claim: (role, claim) => claims.set(role, claim),
    release: (role, claim) => {
      if (claims.get(role) === claim) claims.delete(role);
    },
    get: role => claims.get(role),
    refuse: () => {},
    refusal: () => refusal,
  };
  // Left undisposed: disposing releases the claims under test.
  createRoot(() => {
    DialogConfirmContext.Provider({
      value: slots,
      get children() {
        for (const b of buttons) createConfirmClaim(() => b.role, b);
        return null;
      },
    });
  });
  return (role: ConfirmRole) => claims.get(role);
};

const REASON = "You don't have permission to edit patients";

describe('a dialog confirm withheld for a permission', () => {
  it('is disabled, and carries its reason', () => {
    const get = claimsOf([
      { role: 'plain', disabled: true, disabledReason: REASON },
    ]);
    expect(get('plain')?.disabled()).toBe(true);
    expect(get('plain')?.reason()).toBe(REASON);
  });

  it('keeps Save in the palette, unavailable, instead of runnable (KB-P6)', () => {
    const get = claimsOf([
      { role: 'plain', disabled: true, disabledReason: REASON },
    ]);
    expect(saveUnlisted(get)).toBe(false);
    expect(saveTarget(get)).toBeUndefined();
  });

  it('leaves Save out of the palette when merely disabled (KB-R1)', () => {
    const get = claimsOf([{ role: 'plain', disabled: true }]);
    expect(saveUnlisted(get)).toBe(true);
  });

  it('falls Enter back to Save when only Save & next is withheld (KB-E2)', () => {
    const get = claimsOf([
      { role: 'plain' },
      { role: 'continuing', disabled: true, disabledReason: REASON },
    ]);
    expect(enterTarget(get)).toBe(get('plain'));
  });

  it('gives Enter nothing when Save is withheld too', () => {
    const get = claimsOf([
      { role: 'plain', disabled: true, disabledReason: REASON },
      { role: 'continuing', disabled: true, disabledReason: REASON },
    ]);
    expect(enterTarget(get)).toBeUndefined();
  });

  it('treats an empty reason as no reason, as Button does', () => {
    const get = claimsOf([{ role: 'plain', disabledReason: '' }]);
    expect(get('plain')?.disabled()).toBe(false);
    expect(saveTarget(get)).toBe(get('plain'));
  });
});

// #3253: a click on Create went ahead while the date box held text it refused.
describe('OMS-REG-INV-03.112 — a field holding refused text withholds the confirms', () => {
  const REFUSED = 'Fix “Items expiring before” first.';

  it('withholds Save and Save & next with the field’s reason, and leaves Cancel', () => {
    const get = claimsOf(
      [{ role: 'plain' }, { role: 'continuing' }, { role: 'cancel' }],
      REFUSED
    );
    expect(get('plain')?.disabled()).toBe(true);
    expect(get('plain')?.reason()).toBe(REFUSED);
    expect(get('continuing')?.reason()).toBe(REFUSED);
    expect(get('cancel')?.disabled()).toBe(false);
    expect(enterTarget(get)).toBeUndefined();
  });

  it('keeps a permission reason ahead of the field’s', () => {
    const get = claimsOf(
      [{ role: 'plain', disabled: true, disabledReason: REASON }],
      REFUSED
    );
    expect(get('plain')?.reason()).toBe(REASON);
  });
});
