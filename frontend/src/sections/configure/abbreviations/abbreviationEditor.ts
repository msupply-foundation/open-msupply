import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralAbbreviationsResult,
  DeleteCentralAbbreviationResult,
  InsertCentralAbbreviationResult,
  InsertCentralAbbreviationVariables,
  UpdateCentralAbbreviationResult,
  UpdateCentralAbbreviationVariables,
} from './abbreviations.generated';

/*
 * Configure › Abbreviations — the editor's logic, pure so it is pinned by
 * tests (abbreviationEditor.test.ts): the draft, what each save sends, and
 * where each rule the server can name shows its message. Units' shape
 * (units/unitEditor.ts), plus a delete: nothing refers to an abbreviation, so
 * the server deletes one outright.
 */

export type Abbreviation =
  CentralAbbreviationsResult['centralServer']['abbreviation']['abbreviations']['nodes'][number];

/** The fields the dialog edits: the insert input. */
export type AbbreviationDraft = InsertCentralAbbreviationVariables['input'];

/** The form's fields a rule's message can go beside. */
export type AbbreviationField = 'text' | 'expansion';

/** The abbreviations in the order the list shows them: by their text,
 *  whatever its letter case (as directions match it). */
export const sortedAbbreviations = (
  abbreviations: readonly Abbreviation[]
): Abbreviation[] =>
  [...abbreviations].sort((a, b) =>
    a.text.localeCompare(b.text, undefined, { sensitivity: 'base' })
  );

export const newAbbreviationDraft = (id: string): AbbreviationDraft => ({
  id,
  text: '',
  expansion: '',
});

export const draftFromAbbreviation = (
  abbreviation: Abbreviation
): AbbreviationDraft => ({
  id: abbreviation.id,
  text: abbreviation.text,
  expansion: abbreviation.expansion,
});

/** Save is offered once both are entered. The server checks them too
 *  (CentralAbbreviation…Required), and its answer shows beside the field. */
export const canSaveAbbreviation = (draft: AbbreviationDraft): boolean =>
  draft.text.trim().length > 0 && draft.expansion.trim().length > 0;

export const insertInput = (
  draft: AbbreviationDraft
): InsertCentralAbbreviationVariables['input'] => ({
  id: draft.id,
  text: draft.text.trim(),
  expansion: draft.expansion.trim(),
});

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value. */
export const updateInput = (
  abbreviation: Abbreviation,
  draft: AbbreviationDraft
): UpdateCentralAbbreviationVariables['input'] => {
  const input: UpdateCentralAbbreviationVariables['input'] = {
    id: abbreviation.id,
  };
  const text = draft.text.trim();
  if (text !== abbreviation.text) input.text = text;
  const expansion = draft.expansion.trim();
  if (expansion !== abbreviation.expansion) input.expansion = expansion;
  return input;
};

/** Where each rule the server can name shows its message. */
export const INSERT_ABBREVIATION_RULES: Record<
  ErrorTypename<
    InsertCentralAbbreviationResult['centralServer']['abbreviation']['insertAbbreviation']
  >,
  ErrorRule<AbbreviationField>
> = {
  CentralAbbreviationTextRequired: {
    field: 'text',
    messageKey: 'configure.abbreviations.text-required',
  },
  CentralAbbreviationExpansionRequired: {
    field: 'expansion',
    messageKey: 'configure.abbreviations.expansion-required',
  },
  UniqueValueViolation: {
    field: 'text',
    messageKey: 'configure.abbreviations.text-taken',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.abbreviations.already-exists',
  },
};

export const UPDATE_ABBREVIATION_RULES: Record<
  ErrorTypename<
    UpdateCentralAbbreviationResult['centralServer']['abbreviation']['updateAbbreviation']
  >,
  ErrorRule<AbbreviationField>
> = {
  CentralAbbreviationTextRequired: {
    field: 'text',
    messageKey: 'configure.abbreviations.text-required',
  },
  CentralAbbreviationExpansionRequired: {
    field: 'expansion',
    messageKey: 'configure.abbreviations.expansion-required',
  },
  UniqueValueViolation: {
    field: 'text',
    messageKey: 'configure.abbreviations.text-taken',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.abbreviations.not-found',
  },
};

/** A delete's refusals all belong to the whole record (the dialog's banner). */
export const DELETE_ABBREVIATION_RULES: Record<
  ErrorTypename<
    DeleteCentralAbbreviationResult['centralServer']['abbreviation']['deleteAbbreviation']
  >,
  ErrorRule<never>
> = {
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.abbreviations.not-found',
  },
};

export const insertAbbreviationOutcome = (
  result: GraphqlResult<InsertCentralAbbreviationResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.abbreviation.insertAbbreviation,
    INSERT_ABBREVIATION_RULES
  );

export const updateAbbreviationOutcome = (
  result: GraphqlResult<UpdateCentralAbbreviationResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.abbreviation.updateAbbreviation,
    UPDATE_ABBREVIATION_RULES
  );

export const deleteAbbreviationOutcome = (
  result: GraphqlResult<DeleteCentralAbbreviationResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.abbreviation.deleteAbbreviation,
    DELETE_ABBREVIATION_RULES
  );
