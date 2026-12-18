import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralLocationTypesResult,
  DeleteCentralLocationTypeResult,
  InsertCentralLocationTypeResult,
  InsertCentralLocationTypeVariables,
  UpdateCentralLocationTypeResult,
  UpdateCentralLocationTypeVariables,
} from './locationTypes.generated';

/*
 * Configure › Location types — the editor's logic, pure so it is pinned by
 * tests (locationTypeEditor.test.ts): the list's order, the draft, what each
 * save sends, the temperature range check, and where each rule the server can
 * name shows its message. Unlike most central records a location type can be
 * deleted — the server refuses while anything refers to it.
 */

export type LocationType =
  CentralLocationTypesResult['centralServer']['locationType']['locationTypes']['nodes'][number];

/** The fields the dialog edits. A temperature is undefined while its box is
 *  empty. */
export interface LocationTypeDraft {
  id: string;
  code: string;
  name: string;
  minTemperature: number | undefined;
  maxTemperature: number | undefined;
}

/** The form's fields a rule's message can go beside. */
export type LocationTypeField =
  'code' | 'name' | 'minTemperature' | 'maxTemperature';

/** The list: coldest first (by minimum, then maximum), then by name. */
export const sortedLocationTypes = (
  types: readonly LocationType[]
): LocationType[] =>
  [...types].sort(
    (a, b) =>
      a.minTemperature - b.minTemperature ||
      a.maxTemperature - b.maxTemperature ||
      a.name.localeCompare(b.name)
  );

export const newLocationTypeDraft = (id: string): LocationTypeDraft => ({
  id,
  code: '',
  name: '',
  minTemperature: undefined,
  maxTemperature: undefined,
});

export const draftFromLocationType = (
  type: LocationType
): LocationTypeDraft => ({
  id: type.id,
  code: type.code,
  name: type.name,
  minTemperature: type.minTemperature,
  maxTemperature: type.maxTemperature,
});

/** The maximum is below the minimum — shown beside Max as the user types
 *  (the server refuses it too: CentralLocationTypeMaxBelowMin). */
export const maxBelowMin = (draft: LocationTypeDraft): boolean =>
  draft.minTemperature !== undefined &&
  draft.maxTemperature !== undefined &&
  draft.maxTemperature < draft.minTemperature;

/** Save is offered once there is a code, a name and both temperatures, with
 *  the maximum not below the minimum. */
export const canSaveLocationType = (draft: LocationTypeDraft): boolean =>
  draft.code.trim().length > 0 &&
  draft.name.trim().length > 0 &&
  draft.minTemperature !== undefined &&
  draft.maxTemperature !== undefined &&
  !maxBelowMin(draft);

export const insertInput = (
  draft: LocationTypeDraft
): InsertCentralLocationTypeVariables['input'] => ({
  id: draft.id,
  code: draft.code.trim(),
  name: draft.name.trim(),
  minTemperature: draft.minTemperature ?? 0,
  maxTemperature: draft.maxTemperature ?? 0,
});

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value. */
export const updateInput = (
  type: LocationType,
  draft: LocationTypeDraft
): UpdateCentralLocationTypeVariables['input'] => {
  const input: UpdateCentralLocationTypeVariables['input'] = { id: type.id };
  const code = draft.code.trim();
  if (code !== type.code) input.code = code;
  const name = draft.name.trim();
  if (name !== type.name) input.name = name;
  if (
    draft.minTemperature !== undefined &&
    draft.minTemperature !== type.minTemperature
  )
    input.minTemperature = draft.minTemperature;
  if (
    draft.maxTemperature !== undefined &&
    draft.maxTemperature !== type.maxTemperature
  )
    input.maxTemperature = draft.maxTemperature;
  return input;
};

export const INSERT_LOCATION_TYPE_RULES: Record<
  ErrorTypename<
    InsertCentralLocationTypeResult['centralServer']['locationType']['insertLocationType']
  >,
  ErrorRule<LocationTypeField>
> = {
  CentralLocationTypeCodeRequired: {
    field: 'code',
    messageKey: 'configure.location-types.code-required',
  },
  CentralLocationTypeNameRequired: {
    field: 'name',
    messageKey: 'configure.location-types.name-required',
  },
  CentralLocationTypeMaxBelowMin: {
    field: 'maxTemperature',
    messageKey: 'configure.location-types.max-below-min',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.location-types.code-taken',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.location-types.already-exists',
  },
};

export const UPDATE_LOCATION_TYPE_RULES: Record<
  ErrorTypename<
    UpdateCentralLocationTypeResult['centralServer']['locationType']['updateLocationType']
  >,
  ErrorRule<LocationTypeField>
> = {
  CentralLocationTypeCodeRequired: {
    field: 'code',
    messageKey: 'configure.location-types.code-required',
  },
  CentralLocationTypeNameRequired: {
    field: 'name',
    messageKey: 'configure.location-types.name-required',
  },
  CentralLocationTypeMaxBelowMin: {
    field: 'maxTemperature',
    messageKey: 'configure.location-types.max-below-min',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.location-types.code-taken',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.location-types.not-found',
  },
};

/** A delete's refusals: both are about the whole record, so both go in the
 *  delete dialog's banner. */
export const DELETE_LOCATION_TYPE_RULES: Record<
  ErrorTypename<
    DeleteCentralLocationTypeResult['centralServer']['locationType']['deleteLocationType']
  >,
  ErrorRule<never>
> = {
  CentralLocationTypeInUse: {
    field: 'form',
    messageKey: 'configure.location-types.in-use',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.location-types.not-found',
  },
};

export const insertLocationTypeOutcome = (
  result: GraphqlResult<InsertCentralLocationTypeResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.locationType.insertLocationType,
    INSERT_LOCATION_TYPE_RULES
  );

export const updateLocationTypeOutcome = (
  result: GraphqlResult<UpdateCentralLocationTypeResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.locationType.updateLocationType,
    UPDATE_LOCATION_TYPE_RULES
  );

export const deleteLocationTypeOutcome = (
  result: GraphqlResult<DeleteCentralLocationTypeResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.locationType.deleteLocationType,
    DELETE_LOCATION_TYPE_RULES
  );
