import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  InsertCentralItemWarningResult,
  UpdateCentralItemWarningResult,
} from './itemWarnings.generated';
import {
  canSaveWarning,
  draftFromWarning,
  insertInput,
  insertWarningOutcome,
  newWarningDraft,
  sortedWarnings,
  updateInput,
  updateWarningOutcome,
  type Warning,
} from './itemWarningEditor';

const drowsy: Warning = {
  id: 'warn-1',
  code: 'W2',
  warningText: 'May cause drowsiness',
};
const alcohol: Warning = {
  id: 'warn-2',
  code: 'W10',
  warningText: 'Avoid alcohol',
};
const food: Warning = {
  id: 'warn-3',
  code: '',
  warningText: 'Take with food',
};
const fridge: Warning = {
  id: 'warn-4',
  code: '',
  warningText: 'Keep in the fridge',
};

const insertResult = (
  insertWarning: InsertCentralItemWarningResult['centralServer']['itemWarning']['insertWarning']
): GraphqlResult<InsertCentralItemWarningResult> => ({
  kind: 'success',
  data: { centralServer: { itemWarning: { insertWarning } } },
});
const updateResult = (
  updateWarning: UpdateCentralItemWarningResult['centralServer']['itemWarning']['updateWarning']
): GraphqlResult<UpdateCentralItemWarningResult> => ({
  kind: 'success',
  data: { centralServer: { itemWarning: { updateWarning } } },
});

describe('the list', () => {
  it('shows warnings by code, numbers in a code read as numbers', () => {
    expect(sortedWarnings([alcohol, drowsy]).map(w => w.code)).toEqual([
      'W2',
      'W10',
    ]);
  });

  it('shows warnings with no code first, by their text', () => {
    expect(
      sortedWarnings([drowsy, food, fridge]).map(w => w.warningText)
    ).toEqual(['Keep in the fridge', 'Take with food', 'May cause drowsiness']);
  });
});

describe('adding a warning', () => {
  it("needs the warning's text, not a code", () => {
    expect(canSaveWarning(newWarningDraft('new'))).toBe(false);
    expect(canSaveWarning({ ...newWarningDraft('new'), code: 'W3' })).toBe(
      false
    );
    expect(
      canSaveWarning({ ...newWarningDraft('new'), warningText: '  ' })
    ).toBe(false);
    expect(
      canSaveWarning({ ...newWarningDraft('new'), warningText: 'Shake well' })
    ).toBe(true);
  });

  it('sends the code and text trimmed', () => {
    expect(
      insertInput({
        ...newWarningDraft('new'),
        code: ' W3 ',
        warningText: ' Shake well ',
      })
    ).toEqual({ id: 'new', code: 'W3', warningText: 'Shake well' });
  });
});

describe('changing a warning', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(drowsy, draftFromWarning(drowsy))).toEqual({
      id: 'warn-1',
    });
    expect(
      updateInput(drowsy, { ...draftFromWarning(drowsy), code: 'W20' })
    ).toEqual({ id: 'warn-1', code: 'W20' });
    expect(
      updateInput(drowsy, {
        ...draftFromWarning(drowsy),
        warningText: 'May cause drowsiness. Do not drive.',
      })
    ).toEqual({
      id: 'warn-1',
      warningText: 'May cause drowsiness. Do not drive.',
    });
  });

  it('clears a code by sending it blank', () => {
    expect(
      updateInput(drowsy, { ...draftFromWarning(drowsy), code: ' ' })
    ).toEqual({ id: 'warn-1', code: '' });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the warning comes back', () => {
    expect(
      insertWarningOutcome(
        insertResult({ __typename: 'CentralWarningNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateWarningOutcome(
        updateResult({ __typename: 'CentralWarningNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it("puts missing text beside the warning's text", () => {
    expect(
      insertWarningOutcome(
        insertResult({
          __typename: 'CentralWarningError',
          error: { __typename: 'CentralWarningTextRequired', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'warningText',
      messageKey: 'configure.item-warnings.text-required',
    });
  });

  it('puts a taken code beside the Code field', () => {
    expect(
      updateWarningOutcome(
        updateResult({
          __typename: 'CentralWarningError',
          error: { __typename: 'UniqueValueViolation', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'code',
      messageKey: 'configure.item-warnings.code-taken',
    });
  });

  it('puts a rule about the whole warning in the banner', () => {
    expect(
      insertWarningOutcome(
        insertResult({
          __typename: 'CentralWarningError',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.item-warnings.already-exists',
    });
    expect(
      updateWarningOutcome(
        updateResult({
          __typename: 'CentralWarningError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.item-warnings.not-found',
    });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(insertWarningOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});
