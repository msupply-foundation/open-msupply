import { describe, expect, it } from 'vitest';
import {
  SAVED,
  allCharges,
  chargeChanges,
  chargesInput,
  chargesOfRecord,
  chargesSaved,
  chargesTotal,
  withCharges,
  withoutCharges,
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

describe('the visit charges', () => {
  it('adds every contribution’s charges into the total (OMS-REG-DIS-12.412)', () => {
    const by = withCharges(withCharges({}, 'a', [outpatient]), 'b', [
      inpatient,
    ]);
    expect(allCharges(by)).toEqual([outpatient, inpatient]);
    expect(chargesTotal(allCharges(by))).toBe(15000);
  });

  it('replaces only the setting contribution’s charges (OMS-REG-DIS-12.413)', () => {
    const by = withCharges(withCharges({}, 'a', [outpatient]), 'b', [
      inpatient,
    ]);
    expect(allCharges(withCharges(by, 'a', []))).toEqual([inpatient]);
  });

  it('drops a contribution’s charges when its form throws (OMS-REG-DIS-12.424)', () => {
    const by = withCharges({}, 'a', [outpatient]);
    expect(allCharges(withoutCharges(by, 'a'))).toEqual([]);
    expect(withoutCharges(by, 'missing')).toBe(by);
  });
});

describe('an edited visit’s charges', () => {
  it('starts with the record’s service lines, not its medicines (OMS-REG-DIS-12.420)', () => {
    const by = chargesOfRecord([stockLine, serviceLine('s1', outpatient)]);
    expect(allCharges(by)).toEqual([outpatient]);
    expect(chargesOfRecord([stockLine])).toEqual({});
  });

  it('lets a contribution replace the saved lines for the items it manages (OMS-REG-DIS-12.421)', () => {
    const by = withCharges(
      chargesOfRecord([serviceLine('s1', outpatient)]),
      'laos',
      [inpatient],
      ['fee-out', 'fee-in']
    );
    expect(SAVED in by).toBe(false);
    expect(allCharges(by)).toEqual([inpatient]);
  });

  it('leaves every saved line it doesn’t manage as the record has it (OMS-REG-DIS-12.423)', () => {
    const other = { itemId: 'dressing', name: 'Dressing', price: 800 };
    const lines = [serviceLine('s1', outpatient), serviceLine('s2', other)];
    const by = withCharges(
      chargesOfRecord(lines),
      'laos',
      [outpatient],
      ['fee-out', 'fee-in']
    );
    expect(allCharges(by)).toEqual([other, outpatient]);
    expect(
      chargeChanges('rx', lines, allCharges(by), id => `new-${id}`)
    ).toEqual({
      insertPrescriptionServiceLines: [],
      updatePrescriptionServiceLines: [],
      deletePrescriptionServiceLines: [],
    });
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

describe('the visit charges’ order and a failed form', () => {
  it('keeps each contribution’s place as it sets again (OMS-REG-DIS-12.413)', () => {
    let by = withCharges(withCharges({}, 'a', [outpatient]), 'b', [inpatient]);
    by = withCharges(by, 'a', [{ ...outpatient, price: 6000 }]);
    expect(allCharges(by).map(c => c.itemId)).toEqual(['fee-out', 'fee-in']);
  });

  it('brings an edited record’s charges back when its only form throws (OMS-REG-DIS-12.424)', () => {
    const saved = chargesOfRecord([serviceLine('s1', outpatient)]);
    const by = withCharges(saved, 'laos', [inpatient], ['fee-out', 'fee-in']);
    expect(allCharges(withoutCharges(by, 'laos', saved))).toEqual([outpatient]);
    // Another form's charges stand, and a saved line for an item it charges
    // doesn't come back beside it.
    const two = withCharges(by, 'other', [outpatient]);
    expect(allCharges(withoutCharges(two, 'laos', saved))).toEqual([
      outpatient,
    ]);
  });
});
