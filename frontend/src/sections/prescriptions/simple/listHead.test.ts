import { describe, expect, it } from 'vitest';
import {
  dispenseDisabled,
  showsChargesForm,
  whoTheListIsFor,
} from './listHead';

// spec/prescriptions ui-surface S9 › the list
describe('who the list says it is for', () => {
  // OMS-REG-DIS-12.22
  it('is nobody yet before anyone is chosen', () => {
    expect(whoTheListIsFor({ forName: undefined })).toEqual({
      key: 'label.for-not-chosen-yet',
    });
  });

  // OMS-REG-DIS-12.361, .23, .201
  it('is a new dispense for whoever is chosen', () => {
    expect(whoTheListIsFor({ forName: 'Malfoy, Draco' })).toEqual({
      key: 'label.new-dispense-for',
      name: 'Malfoy, Draco',
    });
  });

  // OMS-REG-DIS-12.285: a visit being edited says who it was for, as an
  // open one does, whoever is chosen meanwhile.
  it('is who the visit was for while it is edited', () => {
    expect(
      whoTheListIsFor({
        editing: { forName: 'Malfoy, Draco · DM1' },
        forName: 'Weasley, Ron',
      })
    ).toEqual({ key: 'label.for-patient', name: 'Malfoy, Draco · DM1' });
  });
});

// spec/prescriptions rules › charges
describe('Dispense and a plugin’s block', () => {
  const ready = {
    hasLines: true,
    editing: false,
    canDispense: true,
    looking: false,
    blocked: undefined,
  };

  it('can be pressed with a list and someone chosen', () => {
    expect(dispenseDisabled(ready)).toBe(false);
  });

  // OMS-REG-DIS-12.414
  it('can’t be pressed while a plugin blocks it, new visit or edit', () => {
    expect(dispenseDisabled({ ...ready, blocked: 'Choose' })).toBe(true);
    expect(
      dispenseDisabled({ ...ready, editing: true, blocked: 'Choose' })
    ).toBe(true);
  });

  it('still deletes an edited visit with nothing left on it, whatever the block', () => {
    expect(
      dispenseDisabled({
        ...ready,
        editing: true,
        hasLines: false,
        blocked: 'Choose',
      })
    ).toBe(false);
  });

  it('has nothing to dispense with an empty new visit', () => {
    expect(dispenseDisabled({ ...ready, hasLines: false })).toBe(true);
  });
});

describe('where the charges forms show', () => {
  // OMS-REG-DIS-12.411
  it('shows once something is on the list, not before', () => {
    expect(showsChargesForm({ hasLines: true, openVisit: false })).toBe(true);
    expect(showsChargesForm({ hasLines: false, openVisit: false })).toBe(false);
  });

  it('never shows over a dispensed visit open in the list’s place', () => {
    expect(showsChargesForm({ hasLines: true, openVisit: true })).toBe(false);
  });
});
