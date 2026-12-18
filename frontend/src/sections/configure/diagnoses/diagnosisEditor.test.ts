import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  DeleteCentralDiagnosisResult,
  InsertCentralDiagnosisResult,
  UpdateCentralDiagnosisResult,
} from './diagnoses.generated';
import {
  canSaveDiagnosis,
  deleteDiagnosisOutcome,
  draftFromDiagnosis,
  insertDiagnosisOutcome,
  insertInput,
  isEnded,
  newDiagnosisDraft,
  sortedDiagnoses,
  updateDiagnosisOutcome,
  updateInput,
  type Diagnosis,
} from './diagnosisEditor';

const malaria: Diagnosis = {
  id: 'diag-1',
  code: 'B54',
  description: 'Malaria',
  notes: 'Unspecified',
  validTill: null,
};
const cholera: Diagnosis = {
  id: 'diag-2',
  code: 'A00',
  description: 'Cholera',
  notes: null,
  validTill: '2026-06-30',
};
const typhoid: Diagnosis = {
  id: 'diag-3',
  code: 'A01',
  description: 'Typhoid',
  notes: null,
  validTill: null,
};

const insertResult = (
  insertDiagnosis: InsertCentralDiagnosisResult['centralServer']['diagnosis']['insertDiagnosis']
): GraphqlResult<InsertCentralDiagnosisResult> => ({
  kind: 'success',
  data: { centralServer: { diagnosis: { insertDiagnosis } } },
});
const updateResult = (
  updateDiagnosis: UpdateCentralDiagnosisResult['centralServer']['diagnosis']['updateDiagnosis']
): GraphqlResult<UpdateCentralDiagnosisResult> => ({
  kind: 'success',
  data: { centralServer: { diagnosis: { updateDiagnosis } } },
});
const deleteResult = (
  deleteDiagnosis: DeleteCentralDiagnosisResult['centralServer']['diagnosis']['deleteDiagnosis']
): GraphqlResult<DeleteCentralDiagnosisResult> => ({
  kind: 'success',
  data: { centralServer: { diagnosis: { deleteDiagnosis } } },
});

describe('the list', () => {
  it('shows diagnoses by code', () => {
    expect(
      sortedDiagnoses([malaria, typhoid, cholera]).map(d => d.code)
    ).toEqual(['A00', 'A01', 'B54']);
  });

  it('reads numbers in a code as numbers', () => {
    const second = { ...typhoid, id: 'd2', code: 'A2' };
    const tenth = { ...typhoid, id: 'd10', code: 'A10' };
    expect(sortedDiagnoses([tenth, second]).map(d => d.code)).toEqual([
      'A2',
      'A10',
    ]);
  });

  it('shows a diagnosis as ended from its valid-until date on', () => {
    // Chosen until the date, not on it.
    expect(isEnded({ validTill: '2026-06-30' }, '2026-06-29')).toBe(false);
    expect(isEnded({ validTill: '2026-06-30' }, '2026-06-30')).toBe(true);
    expect(isEnded({ validTill: '2026-06-30' }, '2026-12-14')).toBe(true);
  });

  it('never shows a diagnosis with no valid-until date as ended', () => {
    expect(isEnded({ validTill: null }, '2026-12-14')).toBe(false);
  });
});

describe('adding a diagnosis', () => {
  it('needs a code and a description', () => {
    const draft = newDiagnosisDraft('new');
    expect(canSaveDiagnosis(draft)).toBe(false);
    expect(canSaveDiagnosis({ ...draft, code: 'A00' })).toBe(false);
    expect(
      canSaveDiagnosis({ ...draft, code: ' ', description: 'Cholera' })
    ).toBe(false);
    expect(
      canSaveDiagnosis({ ...draft, code: 'A00', description: 'Cholera' })
    ).toBe(true);
  });

  it('sends the trimmed fields, no blank notes, and the end date', () => {
    expect(
      insertInput({
        ...newDiagnosisDraft('new'),
        code: ' A00 ',
        description: ' Cholera ',
        notes: '  ',
        validTill: '2027-01-01',
      })
    ).toEqual({
      id: 'new',
      code: 'A00',
      description: 'Cholera',
      notes: null,
      validTill: '2027-01-01',
    });
  });
});

describe('changing a diagnosis', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(malaria, draftFromDiagnosis(malaria))).toEqual({
      id: 'diag-1',
    });
    expect(
      updateInput(malaria, { ...draftFromDiagnosis(malaria), code: 'B54.0' })
    ).toEqual({ id: 'diag-1', code: 'B54.0' });
    expect(
      updateInput(malaria, {
        ...draftFromDiagnosis(malaria),
        description: 'Malaria, unspecified',
      })
    ).toEqual({ id: 'diag-1', description: 'Malaria, unspecified' });
  });

  it('ends a diagnosis by giving it a valid-until date', () => {
    expect(
      updateInput(malaria, {
        ...draftFromDiagnosis(malaria),
        validTill: '2026-12-14',
      })
    ).toEqual({ id: 'diag-1', validTill: { value: '2026-12-14' } });
  });

  it('clears notes and the end date by sending null', () => {
    expect(
      updateInput(malaria, { ...draftFromDiagnosis(malaria), notes: '' })
    ).toEqual({ id: 'diag-1', notes: { value: null } });
    expect(
      updateInput(cholera, { ...draftFromDiagnosis(cholera), validTill: null })
    ).toEqual({ id: 'diag-2', validTill: { value: null } });
    // None before, none now: nothing to send.
    expect(updateInput(cholera, draftFromDiagnosis(cholera))).toEqual({
      id: 'diag-2',
    });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the diagnosis comes back', () => {
    expect(
      insertDiagnosisOutcome(
        insertResult({ __typename: 'CentralDiagnosisNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateDiagnosisOutcome(
        updateResult({ __typename: 'CentralDiagnosisNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts a missing or taken code beside the Code field', () => {
    expect(
      insertDiagnosisOutcome(
        insertResult({
          __typename: 'InsertCentralDiagnosisError',
          error: {
            __typename: 'CentralDiagnosisCodeRequired',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'code',
      messageKey: 'configure.diagnoses.code-required',
    });
    expect(
      updateDiagnosisOutcome(
        updateResult({
          __typename: 'UpdateCentralDiagnosisError',
          error: { __typename: 'UniqueValueViolation', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'code',
      messageKey: 'configure.diagnoses.code-taken',
    });
  });

  it('puts a missing description beside the Description field', () => {
    expect(
      updateDiagnosisOutcome(
        updateResult({
          __typename: 'UpdateCentralDiagnosisError',
          error: {
            __typename: 'CentralDiagnosisDescriptionRequired',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'description',
      messageKey: 'configure.diagnoses.description-required',
    });
  });

  it('puts a rule about the whole diagnosis in the banner', () => {
    expect(
      insertDiagnosisOutcome(
        insertResult({
          __typename: 'InsertCentralDiagnosisError',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.diagnoses.already-exists',
    });
    expect(
      updateDiagnosisOutcome(
        updateResult({
          __typename: 'UpdateCentralDiagnosisError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.diagnoses.not-found',
    });
  });

  it("shows the server's description for a rule it has no message for", () => {
    expect(
      updateDiagnosisOutcome(
        updateResult({
          __typename: 'UpdateCentralDiagnosisError',
          error: {
            // A newer server's rule this screen doesn't know.
            __typename: 'SomethingNew' as 'RecordNotFound',
            description: 'Something new went wrong',
          },
        })
      )
    ).toEqual({
      kind: 'rejected-unknown',
      description: 'Something new went wrong',
    });
  });
});

describe('deleting a diagnosis', () => {
  it('is done when the server answers with the id', () => {
    expect(
      deleteDiagnosisOutcome(
        deleteResult({ __typename: 'DeleteResponse', id: 'diag-1' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('is refused while a prescription names it, saying to end it instead', () => {
    expect(
      deleteDiagnosisOutcome(
        deleteResult({
          __typename: 'DeleteCentralDiagnosisError',
          error: { __typename: 'CentralDiagnosisInUse', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.diagnoses.in-use',
    });
  });

  it('says so when it was already gone', () => {
    expect(
      deleteDiagnosisOutcome(
        deleteResult({
          __typename: 'DeleteCentralDiagnosisError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.diagnoses.not-found',
    });
  });
});
