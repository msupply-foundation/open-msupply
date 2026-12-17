import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConfirmClaim } from '../buttons/createConfirmClaim';
import {
  DialogConfirmContext,
  enterTarget,
  firstRefusal,
  saveTarget,
  saveUnlisted,
  withRefusal,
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

afterEach(() => vi.unstubAllGlobals());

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

  it('names the first field still refusing, and lifts once every field withdraws', () => {
    const expiry = {};
    const received = {};
    let refusals: ReadonlyMap<object, string> = new Map();
    refusals = withRefusal(refusals, expiry, REFUSED);
    refusals = withRefusal(refusals, received, 'Fix “Received” first.');
    expect(firstRefusal(refusals)).toBe(REFUSED);
    refusals = withRefusal(refusals, expiry, undefined);
    expect(firstRefusal(refusals)).toBe('Fix “Received” first.');
    refusals = withRefusal(refusals, received, undefined);
    expect(firstRefusal(refusals)).toBeUndefined();
  });

  it('hands back the same refusals when nothing changes', () => {
    const entry = {};
    const none: ReadonlyMap<object, string> = new Map();
    expect(withRefusal(none, entry, undefined)).toBe(none);
    const one = withRefusal(none, entry, REFUSED);
    expect(withRefusal(one, entry, REFUSED)).toBe(one);
  });

  // Alt+S fires from inside the field (OMS-REG-KBD-01.2, KB-E4): focus has
  // to leave it, as on a mouse press, so the field reads its text first.
  // `onBlur` stands for the field: it refuses its text as focus leaves it.
  const saveFromKey = (onBlur: () => string | undefined) => {
    const steps: string[] = [];
    let claim: ConfirmClaim | undefined;
    let refused: string | undefined;
    const field = { focus: () => steps.push('field') };
    vi.stubGlobal('document', { activeElement: field });
    const slots: DialogConfirmSlots = {
      claim: (_, c) => (claim = c),
      release: () => {},
      get: () => claim,
      refuse: () => {},
      refusal: () => refused,
    };
    createRoot(() => {
      DialogConfirmContext.Provider({
        value: slots,
        get children() {
          const { ref } = createConfirmClaim(() => 'plain', {});
          ref({
            focus: () => {
              steps.push('button');
              refused = onBlur();
            },
            click: () => steps.push('click'),
          } as unknown as HTMLButtonElement);
          return null;
        },
      });
    });
    return { activate: (o?: { focus?: boolean }) => claim?.activate(o), steps };
  };

  it('OMS-REG-KBD-01.2 — Save run from a key focuses the button before clicking it', () => {
    const { activate, steps } = saveFromKey(() => undefined);
    activate({ focus: true });
    activate();
    expect(steps).toEqual(['button', 'click', 'click']);
  });

  it('OMS-REG-KBD-01.2 — focus goes back to the field when it withholds that Save', () => {
    const { activate, steps } = saveFromKey(() => REFUSED);
    activate({ focus: true });
    expect(steps).toEqual(['button', 'click', 'field']);
  });
});
