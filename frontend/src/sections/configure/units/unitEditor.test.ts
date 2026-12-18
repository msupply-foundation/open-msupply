import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  InsertCentralUnitResult,
  UpdateCentralUnitResult,
} from './units.generated';
import {
  canSaveUnit,
  draftFromUnit,
  insertInput,
  insertUnitOutcome,
  newUnitDraft,
  nextIndex,
  sortedUnits,
  updateInput,
  updateUnitOutcome,
  type Unit,
} from './unitEditor';

const tablet: Unit = {
  id: 'unit-1',
  name: 'Tablet',
  description: 'One tablet',
  index: 2,
  isActive: true,
};
const vial: Unit = {
  id: 'unit-2',
  name: 'Vial',
  description: null,
  index: 1,
  isActive: false,
};

const insertResult = (
  insertUnit: InsertCentralUnitResult['centralServer']['unit']['insertUnit']
): GraphqlResult<InsertCentralUnitResult> => ({
  kind: 'success',
  data: { centralServer: { unit: { insertUnit } } },
});
const updateResult = (
  updateUnit: UpdateCentralUnitResult['centralServer']['unit']['updateUnit']
): GraphqlResult<UpdateCentralUnitResult> => ({
  kind: 'success',
  data: { centralServer: { unit: { updateUnit } } },
});

describe('the list', () => {
  it('shows units in their order, then by name', () => {
    expect(sortedUnits([tablet, vial]).map(unit => unit.id)).toEqual([
      'unit-2',
      'unit-1',
    ]);
  });

  it('puts a new unit after the last one', () => {
    expect(nextIndex([tablet, vial])).toBe(3);
    expect(nextIndex([])).toBe(1);
  });
});

describe('adding a unit', () => {
  it('needs a name that is not blank', () => {
    expect(canSaveUnit(newUnitDraft('new', 1))).toBe(false);
    expect(canSaveUnit({ ...newUnitDraft('new', 1), name: '   ' })).toBe(false);
    expect(canSaveUnit({ ...newUnitDraft('new', 1), name: 'Box' })).toBe(true);
  });

  it('sends the trimmed name, no blank description, and the order', () => {
    expect(
      insertInput({
        ...newUnitDraft('new', 4),
        name: ' Box ',
        description: '  ',
      })
    ).toEqual({ id: 'new', name: 'Box', description: null, index: 4 });
  });
});

describe('changing a unit', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(tablet, draftFromUnit(tablet))).toEqual({
      id: 'unit-1',
    });
    expect(
      updateInput(tablet, { ...draftFromUnit(tablet), name: 'Tablets' })
    ).toEqual({ id: 'unit-1', name: 'Tablets' });
    expect(updateInput(tablet, { ...draftFromUnit(tablet), index: 5 })).toEqual(
      { id: 'unit-1', index: 5 }
    );
  });

  it('clears a description by sending it as null', () => {
    expect(
      updateInput(tablet, { ...draftFromUnit(tablet), description: '' })
    ).toEqual({ id: 'unit-1', description: { value: null } });
    // No description before, none now: nothing to send.
    expect(updateInput(vial, draftFromUnit(vial))).toEqual({ id: 'unit-2' });
  });

  it('makes a unit inactive, or active again', () => {
    expect(
      updateInput(tablet, { ...draftFromUnit(tablet), isActive: false })
    ).toEqual({ id: 'unit-1', isActive: false });
    expect(
      updateInput(vial, { ...draftFromUnit(vial), isActive: true })
    ).toEqual({ id: 'unit-2', isActive: true });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the unit comes back', () => {
    expect(
      insertUnitOutcome(
        insertResult({ __typename: 'CentralUnitNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateUnitOutcome(
        updateResult({ __typename: 'CentralUnitNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts a missing or taken name beside the Name field', () => {
    expect(
      insertUnitOutcome(
        insertResult({
          __typename: 'InsertCentralUnitError',
          error: { __typename: 'CentralUnitNameRequired', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'name',
      messageKey: 'messages.unit-name-required',
    });
    expect(
      updateUnitOutcome(
        updateResult({
          __typename: 'UpdateCentralUnitError',
          error: { __typename: 'UniqueValueViolation', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'name',
      messageKey: 'messages.unit-name-taken',
    });
  });

  it('puts a rule about the whole unit in the banner', () => {
    expect(
      insertUnitOutcome(
        insertResult({
          __typename: 'InsertCentralUnitError',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'messages.unit-already-exists',
    });
    expect(
      updateUnitOutcome(
        updateResult({
          __typename: 'UpdateCentralUnitError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'messages.unit-not-found',
    });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(insertUnitOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});
