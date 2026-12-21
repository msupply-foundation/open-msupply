import type { GraphqlResult } from '@/api/graphql';
import type { CalendarDate } from '@/intl/calendarDate';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralDiagnosesResult,
  DeleteCentralDiagnosisResult,
  InsertCentralDiagnosisResult,
  InsertCentralDiagnosisVariables,
  UpdateCentralDiagnosisResult,
  UpdateCentralDiagnosisVariables,
} from './diagnoses.generated';

/*
 * Configure › Diagnoses — the editor's logic, pure so it is pinned by tests
 * (diagnosisEditor.test.ts): the draft, what each save sends, when a
 * diagnosis has ended, and where each rule the server can name shows its
 * message. Units' shape (units/unitEditor.ts), plus a delete the server
 * refuses while a prescription names the diagnosis — it is ended with a
 * valid-until date instead.
 */

export type Diagnosis =
  CentralDiagnosesResult['centralServer']['diagnosis']['diagnoses']['nodes'][number];

type InsertDiagnosisInput = InsertCentralDiagnosisVariables['input'];

/** The fields the dialog edits: the insert input, with the optional ones
 *  always present (blank notes, no end date). */
export type DiagnosisDraft = Omit<
  InsertDiagnosisInput,
  'notes' | 'validTill'
> & {
  notes: string;
  validTill: CalendarDate | null;
};

/** The form's fields a rule's message can go beside. */
export type DiagnosisField = 'code' | 'description' | 'notes' | 'validTill';

/** Ended: chosen on prescriptions until its valid-until date, not on it — so
 *  one whose date is today or earlier is no longer chosen. Calendar dates
 *  (`YYYY-MM-DD`) compare as text. */
export const isEnded = (
  diagnosis: Pick<Diagnosis, 'validTill'>,
  today: CalendarDate
): boolean => diagnosis.validTill != null && diagnosis.validTill <= today;

/** The diagnoses in the order the list shows them: by code (as the server
 *  sends them), numbers in a code read as numbers. */
export const sortedDiagnoses = (diagnoses: readonly Diagnosis[]): Diagnosis[] =>
  [...diagnoses].sort((a, b) =>
    a.code.localeCompare(b.code, undefined, { numeric: true })
  );

export const newDiagnosisDraft = (id: string): DiagnosisDraft => ({
  id,
  code: '',
  description: '',
  notes: '',
  validTill: null,
});

export const draftFromDiagnosis = (diagnosis: Diagnosis): DiagnosisDraft => ({
  id: diagnosis.id,
  code: diagnosis.code,
  description: diagnosis.description,
  notes: diagnosis.notes ?? '',
  validTill: diagnosis.validTill ?? null,
});

/** Save is offered once there is a code and a description. The server checks
 *  them too (CentralDiagnosis…Required), and its answer shows beside the
 *  field. */
export const canSaveDiagnosis = (draft: DiagnosisDraft): boolean =>
  draft.code.trim().length > 0 && draft.description.trim().length > 0;

/** Blank notes are no notes. */
const notesOf = (draft: DiagnosisDraft): string | null =>
  draft.notes.trim() ? draft.notes.trim() : null;

export const insertInput = (draft: DiagnosisDraft): InsertDiagnosisInput => ({
  id: draft.id,
  code: draft.code.trim(),
  description: draft.description.trim(),
  notes: notesOf(draft),
  validTill: draft.validTill,
});

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value. Notes and the end date are cleared by sending null. */
export const updateInput = (
  diagnosis: Diagnosis,
  draft: DiagnosisDraft
): UpdateCentralDiagnosisVariables['input'] => {
  const input: UpdateCentralDiagnosisVariables['input'] = { id: diagnosis.id };
  const code = draft.code.trim();
  if (code !== diagnosis.code) input.code = code;
  const description = draft.description.trim();
  if (description !== diagnosis.description) input.description = description;
  const notes = notesOf(draft);
  if (notes !== (diagnosis.notes ?? null)) input.notes = { value: notes };
  if (draft.validTill !== (diagnosis.validTill ?? null))
    input.validTill = { value: draft.validTill };
  return input;
};

/** Where each rule the server can name shows its message. */
export const INSERT_DIAGNOSIS_RULES: Record<
  ErrorTypename<
    InsertCentralDiagnosisResult['centralServer']['diagnosis']['insertDiagnosis']
  >,
  ErrorRule<DiagnosisField>
> = {
  CentralDiagnosisCodeRequired: {
    field: 'code',
    messageKey: 'configure.diagnoses.code-required',
  },
  CentralDiagnosisDescriptionRequired: {
    field: 'description',
    messageKey: 'configure.diagnoses.description-required',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.diagnoses.code-taken',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.diagnoses.already-exists',
  },
};

export const UPDATE_DIAGNOSIS_RULES: Record<
  ErrorTypename<
    UpdateCentralDiagnosisResult['centralServer']['diagnosis']['updateDiagnosis']
  >,
  ErrorRule<DiagnosisField>
> = {
  CentralDiagnosisCodeRequired: {
    field: 'code',
    messageKey: 'configure.diagnoses.code-required',
  },
  CentralDiagnosisDescriptionRequired: {
    field: 'description',
    messageKey: 'configure.diagnoses.description-required',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.diagnoses.code-taken',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.diagnoses.not-found',
  },
};

/** A delete's refusals belong to the whole record (the confirmation's
 *  banner). In use: say how to end it instead. */
export const DELETE_DIAGNOSIS_RULES: Record<
  ErrorTypename<
    DeleteCentralDiagnosisResult['centralServer']['diagnosis']['deleteDiagnosis']
  >,
  ErrorRule<never>
> = {
  CentralDiagnosisInUse: {
    field: 'form',
    messageKey: 'configure.diagnoses.in-use',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.diagnoses.not-found',
  },
};

export const insertDiagnosisOutcome = (
  result: GraphqlResult<InsertCentralDiagnosisResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.diagnosis.insertDiagnosis,
    INSERT_DIAGNOSIS_RULES
  );

export const updateDiagnosisOutcome = (
  result: GraphqlResult<UpdateCentralDiagnosisResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.diagnosis.updateDiagnosis,
    UPDATE_DIAGNOSIS_RULES
  );

export const deleteDiagnosisOutcome = (
  result: GraphqlResult<DeleteCentralDiagnosisResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.diagnosis.deleteDiagnosis,
    DELETE_DIAGNOSIS_RULES
  );
