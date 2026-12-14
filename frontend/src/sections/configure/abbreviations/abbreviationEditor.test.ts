import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  DeleteCentralAbbreviationResult,
  InsertCentralAbbreviationResult,
  UpdateCentralAbbreviationResult,
} from './abbreviations.generated';
import {
  canSaveAbbreviation,
  deleteAbbreviationOutcome,
  draftFromAbbreviation,
  insertAbbreviationOutcome,
  insertInput,
  newAbbreviationDraft,
  sortedAbbreviations,
  updateAbbreviationOutcome,
  updateInput,
  type Abbreviation,
} from './abbreviationEditor';

const twiceADay: Abbreviation = {
  id: 'abbr-1',
  text: 'bd',
  expansion: 'twice a day',
};
const asNeeded: Abbreviation = {
  id: 'abbr-2',
  text: 'PRN',
  expansion: 'as needed',
};
const atNight: Abbreviation = {
  id: 'abbr-3',
  text: 'nocte',
  expansion: 'at night',
};

const insertResult = (
  insertAbbreviation: InsertCentralAbbreviationResult['centralServer']['abbreviation']['insertAbbreviation']
): GraphqlResult<InsertCentralAbbreviationResult> => ({
  kind: 'success',
  data: { centralServer: { abbreviation: { insertAbbreviation } } },
});
const updateResult = (
  updateAbbreviation: UpdateCentralAbbreviationResult['centralServer']['abbreviation']['updateAbbreviation']
): GraphqlResult<UpdateCentralAbbreviationResult> => ({
  kind: 'success',
  data: { centralServer: { abbreviation: { updateAbbreviation } } },
});
const deleteResult = (
  deleteAbbreviation: DeleteCentralAbbreviationResult['centralServer']['abbreviation']['deleteAbbreviation']
): GraphqlResult<DeleteCentralAbbreviationResult> => ({
  kind: 'success',
  data: { centralServer: { abbreviation: { deleteAbbreviation } } },
});

describe('the list', () => {
  it('shows abbreviations by their text, whatever its letter case', () => {
    expect(
      sortedAbbreviations([asNeeded, atNight, twiceADay]).map(a => a.text)
    ).toEqual(['bd', 'nocte', 'PRN']);
  });
});

describe('adding an abbreviation', () => {
  it('needs both the text and what it expands to', () => {
    const draft = newAbbreviationDraft('new');
    expect(canSaveAbbreviation(draft)).toBe(false);
    expect(canSaveAbbreviation({ ...draft, text: 'tds' })).toBe(false);
    expect(
      canSaveAbbreviation({ ...draft, text: 'tds', expansion: '   ' })
    ).toBe(false);
    expect(
      canSaveAbbreviation({
        ...draft,
        text: 'tds',
        expansion: 'three times a day',
      })
    ).toBe(true);
  });

  it('sends both trimmed', () => {
    expect(
      insertInput({
        ...newAbbreviationDraft('new'),
        text: ' tds ',
        expansion: ' three times a day ',
      })
    ).toEqual({ id: 'new', text: 'tds', expansion: 'three times a day' });
  });
});

describe('changing an abbreviation', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(twiceADay, draftFromAbbreviation(twiceADay))).toEqual({
      id: 'abbr-1',
    });
    expect(
      updateInput(twiceADay, {
        ...draftFromAbbreviation(twiceADay),
        expansion: 'two times a day',
      })
    ).toEqual({ id: 'abbr-1', expansion: 'two times a day' });
    expect(
      updateInput(twiceADay, {
        ...draftFromAbbreviation(twiceADay),
        text: 'BD ',
      })
    ).toEqual({ id: 'abbr-1', text: 'BD' });
  });

  it('treats surrounding spaces as no change', () => {
    expect(
      updateInput(twiceADay, {
        ...draftFromAbbreviation(twiceADay),
        text: ' bd ',
      })
    ).toEqual({ id: 'abbr-1' });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the abbreviation comes back', () => {
    expect(
      insertAbbreviationOutcome(
        insertResult({ __typename: 'CentralAbbreviationNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateAbbreviationOutcome(
        updateResult({ __typename: 'CentralAbbreviationNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts a missing or taken text beside the Abbreviation field', () => {
    expect(
      insertAbbreviationOutcome(
        insertResult({
          __typename: 'InsertCentralAbbreviationError',
          error: {
            __typename: 'CentralAbbreviationTextRequired',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'text',
      messageKey: 'configure.abbreviations.text-required',
    });
    expect(
      updateAbbreviationOutcome(
        updateResult({
          __typename: 'UpdateCentralAbbreviationError',
          error: { __typename: 'UniqueValueViolation', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'text',
      messageKey: 'configure.abbreviations.text-taken',
    });
  });

  it('puts a missing expansion beside the Expansion field', () => {
    expect(
      updateAbbreviationOutcome(
        updateResult({
          __typename: 'UpdateCentralAbbreviationError',
          error: {
            __typename: 'CentralAbbreviationExpansionRequired',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'expansion',
      messageKey: 'configure.abbreviations.expansion-required',
    });
  });

  it('puts a rule about the whole abbreviation in the banner', () => {
    expect(
      insertAbbreviationOutcome(
        insertResult({
          __typename: 'InsertCentralAbbreviationError',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.abbreviations.already-exists',
    });
    expect(
      updateAbbreviationOutcome(
        updateResult({
          __typename: 'UpdateCentralAbbreviationError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.abbreviations.not-found',
    });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(insertAbbreviationOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});

describe('deleting an abbreviation', () => {
  it('is done when the server answers with the id', () => {
    expect(
      deleteAbbreviationOutcome(
        deleteResult({ __typename: 'DeleteResponse', id: 'abbr-1' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('says so when it was already gone', () => {
    expect(
      deleteAbbreviationOutcome(
        deleteResult({
          __typename: 'DeleteCentralAbbreviationError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.abbreviations.not-found',
    });
  });
});
