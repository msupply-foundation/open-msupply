import { describe, expect, it } from 'vitest';
import {
  chargeChanges,
  chargesInput,
  chargesOfRecord,
  chargesSaved,
  chargesTotal,
  combineCharges,
  type ChargesPart,
} from './visitCharges';

const outpatient = { itemId: 'fee-out', name: 'Outpatient fee', price: 5000 };
const inpatient = { itemId: 'fee-in', name: 'Inpatient fee', price: 10000 };

const serviceLine = (
  id: string,
  charge: { itemId: string; name: string; price: number }
) => ({
  id,
  type: 'SERVICE',
  itemId: charge.itemId,
  itemName: charge.name,
  totalBeforeTax: charge.price,
});

const stockLine = {
  id: 'stock-1',
  type: 'STOCK_OUT',
  itemId: 'amox',
  itemName: 'Amoxicillin',
  totalBeforeTax: 1200,
};

const ready = (
  charges: { itemId: string; name: string; price: number }[],
  manages: string[] = [],
  blocked?: string
): ChargesPart => ({
  kind: 'ready',
  evaluation: { charges, manages, ...(blocked ? { blocked } : {}) },
});

describe('the visit charges (rules › charges)', () => {
  it('adds every plugin’s charges into the total, in order (OMS-REG-DIS-12.412)', () => {
    const { charges } = combineCharges(
      [],
      [ready([outpatient]), ready([inpatient])]
    );
    expect(charges).toEqual([outpatient, inpatient]);
    expect(chargesTotal(charges)).toBe(15000);
  });

  it('holds Dispense with a plugin’s reason (OMS-REG-DIS-12.414)', () => {
    expect(
      combineCharges([], [ready([], ['fee-out'], 'Choose')]).blocked
    ).toEqual({ kind: 'plugin', message: 'Choose' });
    expect(combineCharges([], [ready([outpatient])]).blocked).toBeUndefined();
  });

  it('holds Dispense while a plugin is still loading, before any reason', () => {
    expect(
      combineCharges([], [ready([], [], 'Choose'), { kind: 'loading' }]).blocked
    ).toEqual({ kind: 'loading' });
  });

  it('charges nothing and holds nothing for a plugin that failed (OMS-REG-DIS-12.424)', () => {
    expect(combineCharges([], [{ kind: 'failed' }])).toEqual({
      charges: [],
      blocked: undefined,
    });
  });
});

describe('an edited visit’s charges', () => {
  const other = { itemId: 'dressing', name: 'Dressing', price: 800 };

  it('starts from the record’s service lines, not its medicines (OMS-REG-DIS-12.420)', () => {
    expect(chargesOfRecord([stockLine, serviceLine('s1', outpatient)])).toEqual(
      [outpatient]
    );
  });

  it('lets a plugin replace the saved lines for the items it manages (OMS-REG-DIS-12.421)', () => {
    const { charges } = combineCharges(
      [outpatient],
      [ready([inpatient], ['fee-out', 'fee-in'])]
    );
    expect(charges).toEqual([inpatient]);
  });

  it('keeps every saved line no plugin manages, so Save changes deletes none (OMS-REG-DIS-12.423)', () => {
    const lines = [serviceLine('s1', outpatient), serviceLine('s2', other)];
    const { charges } = combineCharges(chargesOfRecord(lines), [
      ready([outpatient], ['fee-out', 'fee-in']),
    ]);
    expect(charges).toEqual([other, outpatient]);
    expect(chargesSaved(lines, charges)).toBe(true);
  });

  it('keeps every saved line while a plugin loads or after it fails (OMS-REG-DIS-12.424)', () => {
    expect(combineCharges([outpatient], [{ kind: 'loading' }]).charges).toEqual(
      [outpatient]
    );
    expect(combineCharges([outpatient], [{ kind: 'failed' }]).charges).toEqual([
      outpatient,
    ]);
  });
});

describe('Dispense’s service lines', () => {
  it('saves each charge at its price, with no tax (OMS-REG-DIS-12.415)', () => {
    let n = 0;
    expect(chargesInput('rx', [outpatient], () => `id-${++n}`)).toEqual([
      {
        id: 'id-1',
        invoiceId: 'rx',
        itemId: 'fee-out',
        name: 'Outpatient fee',
        totalBeforeTax: 5000,
      },
    ]);
  });
});

describe('Save changes’ service lines', () => {
  const lineIdFor = (itemId: string) => `new-${itemId}`;

  it('changes nothing when the charges are the record’s (OMS-REG-DIS-12.422, .423)', () => {
    const lines = [stockLine, serviceLine('s1', outpatient)];
    expect(chargeChanges('rx', lines, [outpatient], lineIdFor)).toEqual({
      insertPrescriptionServiceLines: [],
      updatePrescriptionServiceLines: [],
      deletePrescriptionServiceLines: [],
    });
    expect(chargesSaved(lines, [outpatient])).toBe(true);
  });

  it('updates a charge whose price or name changed (OMS-REG-DIS-12.421)', () => {
    const changes = chargeChanges(
      'rx',
      [serviceLine('s1', outpatient)],
      [{ ...outpatient, price: 6000 }],
      lineIdFor
    );
    expect(changes.updatePrescriptionServiceLines).toEqual([
      { id: 's1', name: 'Outpatient fee', totalBeforeTax: 6000 },
    ]);
    expect(changes.insertPrescriptionServiceLines).toEqual([]);
    expect(changes.deletePrescriptionServiceLines).toEqual([]);
  });

  it('deletes a charge no longer there and adds a new one (OMS-REG-DIS-12.421)', () => {
    const changes = chargeChanges(
      'rx',
      [stockLine, serviceLine('s1', outpatient)],
      [inpatient],
      lineIdFor
    );
    expect(changes.deletePrescriptionServiceLines).toEqual([{ id: 's1' }]);
    expect(changes.insertPrescriptionServiceLines).toEqual([
      {
        id: 'new-fee-in',
        invoiceId: 'rx',
        itemId: 'fee-in',
        name: 'Inpatient fee',
        totalBeforeTax: 10000,
      },
    ]);
    expect(chargesSaved([serviceLine('s1', outpatient)], [inpatient])).toBe(
      false
    );
  });
});
