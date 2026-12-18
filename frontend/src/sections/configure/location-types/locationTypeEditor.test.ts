import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  DeleteCentralLocationTypeResult,
  InsertCentralLocationTypeResult,
  UpdateCentralLocationTypeResult,
} from './locationTypes.generated';
import {
  canSaveLocationType,
  deleteLocationTypeOutcome,
  draftFromLocationType,
  insertInput,
  insertLocationTypeOutcome,
  maxBelowMin,
  newLocationTypeDraft,
  sortedLocationTypes,
  updateInput,
  updateLocationTypeOutcome,
  type LocationType,
} from './locationTypeEditor';

const fridge: LocationType = {
  id: 'fridge',
  code: 'FR',
  name: 'Fridge',
  minTemperature: 2,
  maxTemperature: 8,
};
const freezer: LocationType = {
  id: 'freezer',
  code: 'FZ',
  name: 'Freezer',
  minTemperature: -25,
  maxTemperature: -15,
};
const room: LocationType = {
  id: 'room',
  code: 'RT',
  name: 'Room temperature',
  minTemperature: 2,
  maxTemperature: 25,
};

type InsertAnswer =
  InsertCentralLocationTypeResult['centralServer']['locationType']['insertLocationType'];
type UpdateAnswer =
  UpdateCentralLocationTypeResult['centralServer']['locationType']['updateLocationType'];
type DeleteAnswer =
  DeleteCentralLocationTypeResult['centralServer']['locationType']['deleteLocationType'];

const insertResult = (
  insertLocationType: InsertAnswer
): GraphqlResult<InsertCentralLocationTypeResult> => ({
  kind: 'success',
  data: { centralServer: { locationType: { insertLocationType } } },
});
const updateResult = (
  updateLocationType: UpdateAnswer
): GraphqlResult<UpdateCentralLocationTypeResult> => ({
  kind: 'success',
  data: { centralServer: { locationType: { updateLocationType } } },
});
const deleteResult = (
  deleteLocationType: DeleteAnswer
): GraphqlResult<DeleteCentralLocationTypeResult> => ({
  kind: 'success',
  data: { centralServer: { locationType: { deleteLocationType } } },
});

const complete = {
  ...newLocationTypeDraft('new'),
  code: 'CR',
  name: 'Cold room',
  minTemperature: 2,
  maxTemperature: 8,
};

describe('the list', () => {
  it('shows the coldest first, then by maximum, then by name', () => {
    expect(
      sortedLocationTypes([room, fridge, freezer]).map(type => type.id)
    ).toEqual(['freezer', 'fridge', 'room']);
  });
});

describe('adding a location type', () => {
  it('needs a code, a name and both temperatures', () => {
    expect(canSaveLocationType(newLocationTypeDraft('new'))).toBe(false);
    expect(canSaveLocationType(complete)).toBe(true);
    expect(canSaveLocationType({ ...complete, code: ' ' })).toBe(false);
    expect(canSaveLocationType({ ...complete, name: '' })).toBe(false);
    expect(
      canSaveLocationType({ ...complete, minTemperature: undefined })
    ).toBe(false);
    expect(
      canSaveLocationType({ ...complete, maxTemperature: undefined })
    ).toBe(false);
  });

  it('refuses a maximum below the minimum, but allows them equal', () => {
    const inverted = { ...complete, minTemperature: 8, maxTemperature: 2 };
    expect(maxBelowMin(inverted)).toBe(true);
    expect(canSaveLocationType(inverted)).toBe(false);
    const equal = { ...complete, minTemperature: 4, maxTemperature: 4 };
    expect(maxBelowMin(equal)).toBe(false);
    expect(canSaveLocationType(equal)).toBe(true);
  });

  it('allows temperatures below zero', () => {
    expect(
      canSaveLocationType({
        ...complete,
        minTemperature: -25,
        maxTemperature: -15,
      })
    ).toBe(true);
  });

  it('sends the trimmed code and name with the range', () => {
    expect(
      insertInput({ ...complete, code: ' CR ', name: ' Cold room ' })
    ).toEqual({
      id: 'new',
      code: 'CR',
      name: 'Cold room',
      minTemperature: 2,
      maxTemperature: 8,
    });
  });
});

describe('changing a location type', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(fridge, draftFromLocationType(fridge))).toEqual({
      id: 'fridge',
    });
    expect(
      updateInput(fridge, { ...draftFromLocationType(fridge), name: 'Fridges' })
    ).toEqual({ id: 'fridge', name: 'Fridges' });
    expect(
      updateInput(fridge, {
        ...draftFromLocationType(fridge),
        minTemperature: 0,
        maxTemperature: 10,
      })
    ).toEqual({ id: 'fridge', minTemperature: 0, maxTemperature: 10 });
    expect(
      updateInput(fridge, { ...draftFromLocationType(fridge), code: 'FRG' })
    ).toEqual({ id: 'fridge', code: 'FRG' });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the location type comes back', () => {
    expect(
      insertLocationTypeOutcome(
        insertResult({ __typename: 'CentralLocationTypeNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateLocationTypeOutcome(
        updateResult({ __typename: 'CentralLocationTypeNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts each field rule beside its field', () => {
    const refused = (
      typename: Extract<
        InsertAnswer,
        { __typename: 'InsertCentralLocationTypeError' }
      >['error']['__typename']
    ) =>
      insertLocationTypeOutcome(
        insertResult({
          __typename: 'InsertCentralLocationTypeError',
          error: { __typename: typename, description: '' },
        })
      );
    expect(refused('CentralLocationTypeCodeRequired')).toMatchObject({
      field: 'code',
      messageKey: 'configure.location-types.code-required',
    });
    expect(refused('UniqueValueViolation')).toMatchObject({
      field: 'code',
      messageKey: 'configure.location-types.code-taken',
    });
    expect(refused('CentralLocationTypeNameRequired')).toMatchObject({
      field: 'name',
      messageKey: 'configure.location-types.name-required',
    });
    expect(refused('CentralLocationTypeMaxBelowMin')).toMatchObject({
      field: 'maxTemperature',
      messageKey: 'configure.location-types.max-below-min',
    });
    expect(refused('RecordAlreadyExist')).toMatchObject({
      field: 'form',
      messageKey: 'configure.location-types.already-exists',
    });
  });

  it('puts a vanished location type in the banner', () => {
    expect(
      updateLocationTypeOutcome(
        updateResult({
          __typename: 'UpdateCentralLocationTypeError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.location-types.not-found',
    });
  });
});

describe('deleting a location type', () => {
  it('is done when the server answers with the deleted id', () => {
    expect(
      deleteLocationTypeOutcome(
        deleteResult({ __typename: 'DeleteResponse', id: 'fridge' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('says why when something still uses it', () => {
    expect(
      deleteLocationTypeOutcome(
        deleteResult({
          __typename: 'DeleteCentralLocationTypeError',
          error: { __typename: 'CentralLocationTypeInUse', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.location-types.in-use',
    });
  });

  it('says so when it is already gone', () => {
    expect(
      deleteLocationTypeOutcome(
        deleteResult({
          __typename: 'DeleteCentralLocationTypeError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toMatchObject({ messageKey: 'configure.location-types.not-found' });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(deleteLocationTypeOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});
