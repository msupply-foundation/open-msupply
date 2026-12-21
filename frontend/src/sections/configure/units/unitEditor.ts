import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralUnitsResult,
  InsertCentralUnitResult,
  InsertCentralUnitVariables,
  UpdateCentralUnitResult,
  UpdateCentralUnitVariables,
} from './units.generated';

/*
 * Configure › Units — the editor's logic, pure so it is pinned by tests
 * (unitEditor.test.ts): the draft, what each save sends, and where each rule
 * the server can name shows its message.
 *
 * THE PATTERN for the next lists (currencies, reasons, …): a draft shaped like
 * the insert input, an insert input and an update input built from it (the
 * update sends only what changed), and a table of the mutation's error
 * typenames to the field each message goes beside.
 */

export type Unit =
  CentralUnitsResult['centralServer']['unit']['units']['nodes'][number];

/** The fields the dialog edits. `isActive` only applies to an edit: a new
 *  unit is active. */
export type UnitDraft = InsertCentralUnitVariables['input'] & {
  isActive: boolean;
};

/** The form's fields a rule's message can go beside. */
export type UnitField = 'name' | 'description' | 'index';

/** The units in the order lists show them: by their order, then name. */
export const sortedUnits = (units: readonly Unit[]): Unit[] =>
  [...units].sort((a, b) => a.index - b.index || a.name.localeCompare(b.name));

/** A new unit goes after the last one. */
export const nextIndex = (units: readonly Unit[]): number =>
  units.reduce((max, unit) => Math.max(max, unit.index), 0) + 1;

export const newUnitDraft = (id: string, index: number): UnitDraft => ({
  id,
  name: '',
  description: '',
  index,
  isActive: true,
});

export const draftFromUnit = (unit: Unit): UnitDraft => ({
  id: unit.id,
  name: unit.name,
  description: unit.description ?? '',
  index: unit.index,
  isActive: unit.isActive,
});

/** Save is offered once there is a name. The server checks it too
 *  (CentralUnitNameRequired), and its answer shows beside the field. */
export const canSaveUnit = (draft: UnitDraft): boolean =>
  draft.name.trim().length > 0;

/** A blank description is no description. */
const descriptionOf = (draft: UnitDraft): string | null =>
  draft.description?.trim() ? draft.description.trim() : null;

export const insertInput = (
  draft: UnitDraft
): InsertCentralUnitVariables['input'] => ({
  id: draft.id,
  name: draft.name.trim(),
  description: descriptionOf(draft),
  index: draft.index,
});

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value, so a save never overwrites what it did not touch. */
export const updateInput = (
  unit: Unit,
  draft: UnitDraft
): UpdateCentralUnitVariables['input'] => {
  const input: UpdateCentralUnitVariables['input'] = { id: unit.id };
  const name = draft.name.trim();
  if (name !== unit.name) input.name = name;
  const description = descriptionOf(draft);
  if (description !== (unit.description ?? null))
    input.description = { value: description };
  if (draft.index !== unit.index) input.index = draft.index;
  if (draft.isActive !== unit.isActive) input.isActive = draft.isActive;
  return input;
};

/** Where each rule the server can name shows its message. */
export const INSERT_UNIT_RULES: Record<
  ErrorTypename<InsertCentralUnitResult['centralServer']['unit']['insertUnit']>,
  ErrorRule<UnitField>
> = {
  CentralUnitNameRequired: {
    field: 'name',
    messageKey: 'messages.unit-name-required',
  },
  UniqueValueViolation: {
    field: 'name',
    messageKey: 'messages.unit-name-taken',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'messages.unit-already-exists',
  },
};

export const UPDATE_UNIT_RULES: Record<
  ErrorTypename<UpdateCentralUnitResult['centralServer']['unit']['updateUnit']>,
  ErrorRule<UnitField>
> = {
  CentralUnitNameRequired: {
    field: 'name',
    messageKey: 'messages.unit-name-required',
  },
  UniqueValueViolation: {
    field: 'name',
    messageKey: 'messages.unit-name-taken',
  },
  RecordNotFound: { field: 'form', messageKey: 'messages.unit-not-found' },
};

export const insertUnitOutcome = (
  result: GraphqlResult<InsertCentralUnitResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.unit.insertUnit,
    INSERT_UNIT_RULES
  );

export const updateUnitOutcome = (
  result: GraphqlResult<UpdateCentralUnitResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.unit.updateUnit,
    UPDATE_UNIT_RULES
  );
