import type { GraphqlResult } from '@/api/graphql';
import type {
  ErrorRule,
  ErrorTypename,
  SaveOutcome,
} from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralMasterListFieldsFragment,
  CentralMasterListsVariables,
  InsertCentralMasterListResult,
  InsertCentralMasterListVariables,
  UpdateCentralMasterListResult,
  UpdateCentralMasterListVariables,
} from './masterLists.generated';

/*
 * Configure › Master lists — a list's own fields: the draft, what each save
 * sends and where each rule the server can name shows its message. Pure, so
 * it is pinned by masterListEditor.test.ts. The Units pattern
 * (units/unitEditor.ts), plus one twist: a taken value (UniqueValueViolation)
 * says whether the name or the code is taken, so its message goes beside
 * that field.
 */

export type MasterList = CentralMasterListFieldsFragment;

/** Whether the list shows every list, or only the active or inactive ones. */
export type StatusFilter = 'all' | 'active' | 'inactive';

/** The list's query filter: the search text (name or code) and the status. */
export const listFilter = (
  text: string,
  status: StatusFilter
): NonNullable<CentralMasterListsVariables['filter']> => ({
  text: text.trim() || null,
  isActive: status === 'all' ? null : status === 'active',
});

/** The fields a list's editors edit. Adding a list sets name, code and
 *  description; the Details card edits them all. */
export interface MasterListDraft {
  id: string;
  name: string;
  code: string;
  description: string;
  isActive: boolean;
  isDefaultPriceList: boolean;
  /** Empty for no discount. */
  discountPercentage: number | undefined;
}

/** The fields a rule's message can go beside. */
export type MasterListField =
  'name' | 'code' | 'description' | 'isDefaultPriceList' | 'discountPercentage';

export const newMasterListDraft = (id: string): MasterListDraft => ({
  id,
  name: '',
  code: '',
  description: '',
  isActive: true,
  isDefaultPriceList: false,
  discountPercentage: undefined,
});

export const draftFromMasterList = (list: MasterList): MasterListDraft => ({
  id: list.id,
  name: list.name,
  code: list.code,
  description: list.description,
  isActive: list.isActive,
  isDefaultPriceList: list.isDefaultPriceList,
  discountPercentage: list.discountPercentage ?? undefined,
});

/** Save is offered once there is a name (the server checks it too,
 *  CentralMasterListNameRequired) and a discount, if any, is 0–100. */
export const canSaveMasterList = (draft: MasterListDraft): boolean =>
  draft.name.trim().length > 0 && discountInRange(draft.discountPercentage);

export const discountInRange = (discount: number | undefined): boolean =>
  discount === undefined || (discount >= 0 && discount <= 100);

export const insertInput = (
  draft: MasterListDraft
): InsertCentralMasterListVariables['input'] => ({
  id: draft.id,
  name: draft.name.trim(),
  code: draft.code.trim(),
  description: draft.description.trim(),
});

/** An edit sends only what changed: a field left out keeps its saved value,
 *  so a save never overwrites what it did not touch. A cleared discount is
 *  sent as `{ value: null }`. */
export const updateInput = (
  list: MasterList,
  draft: MasterListDraft
): UpdateCentralMasterListVariables['input'] => {
  const input: UpdateCentralMasterListVariables['input'] = { id: list.id };
  const name = draft.name.trim();
  if (name !== list.name) input.name = name;
  const code = draft.code.trim();
  if (code !== list.code) input.code = code;
  const description = draft.description.trim();
  if (description !== list.description) input.description = description;
  if (draft.isActive !== list.isActive) input.isActive = draft.isActive;
  if (draft.isDefaultPriceList !== list.isDefaultPriceList)
    input.isDefaultPriceList = draft.isDefaultPriceList;
  const discount = draft.discountPercentage ?? null;
  if (discount !== (list.discountPercentage ?? null))
    input.discountPercentage = { value: discount };
  return input;
};

/** Whether an update input changes anything (more than its id). */
export const hasChanges = (
  input: UpdateCentralMasterListVariables['input']
): boolean => Object.keys(input).length > 1;

type InsertAnswer =
  InsertCentralMasterListResult['centralServer']['masterList']['insertMasterList'];
type UpdateAnswer =
  UpdateCentralMasterListResult['centralServer']['masterList']['updateMasterList'];

const SHARED_RULES = {
  CentralMasterListNameRequired: {
    field: 'name',
    messageKey: 'configure.master-lists.error.name-required',
  },
  // The field is refined from the error's own `field` (takenOutcome).
  UniqueValueViolation: {
    field: 'name',
    messageKey: 'configure.master-lists.error.name-taken',
  },
  CentralMasterListDiscountOutOfRange: {
    field: 'discountPercentage',
    messageKey: 'configure.master-lists.error.discount-out-of-range',
  },
  CentralMasterListDefaultPriceListTaken: {
    field: 'isDefaultPriceList',
    messageKey: 'configure.master-lists.error.default-price-list-taken',
  },
} as const satisfies Record<string, ErrorRule<MasterListField>>;

export const INSERT_MASTER_LIST_RULES: Record<
  ErrorTypename<InsertAnswer>,
  ErrorRule<MasterListField>
> = {
  ...SHARED_RULES,
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.master-lists.error.already-exists',
  },
};

export const UPDATE_MASTER_LIST_RULES: Record<
  ErrorTypename<UpdateAnswer>,
  ErrorRule<MasterListField>
> = {
  ...SHARED_RULES,
  CentralMasterListProtected: {
    field: 'form',
    messageKey: 'configure.master-lists.error.protected',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.master-lists.error.not-found',
  },
};

/** Where a message shows on a form that has only some of the fields (the
 *  Add dialog): beside its field when the form has it, else in the banner, so
 *  no message is lost. */
export const placeOn = <F extends string>(
  field: F | 'form',
  shown: readonly F[]
): F | 'form' => (shown.some(f => f === field) ? field : 'form');

/** A taken code goes beside Code; a taken name (or any other) beside Name. */
const takenOutcome = (
  answer: InsertAnswer | UpdateAnswer,
  outcome: SaveOutcome<MasterListField>
): SaveOutcome<MasterListField> =>
  'error' in answer &&
  answer.error.__typename === 'UniqueValueViolation' &&
  answer.error.field === 'code'
    ? {
        kind: 'rejected',
        field: 'code',
        messageKey: 'configure.master-lists.error.code-taken',
      }
    : outcome;

export const insertMasterListOutcome = (
  result: GraphqlResult<InsertCentralMasterListResult>
): SaveOutcome<MasterListField> => {
  const outcome = saveOutcome(
    result,
    data => data.centralServer.masterList.insertMasterList,
    INSERT_MASTER_LIST_RULES
  );
  return result.kind === 'success'
    ? takenOutcome(
        result.data.centralServer.masterList.insertMasterList,
        outcome
      )
    : outcome;
};

export const updateMasterListOutcome = (
  result: GraphqlResult<UpdateCentralMasterListResult>
): SaveOutcome<MasterListField> => {
  const outcome = saveOutcome(
    result,
    data => data.centralServer.masterList.updateMasterList,
    UPDATE_MASTER_LIST_RULES
  );
  return result.kind === 'success'
    ? takenOutcome(
        result.data.centralServer.masterList.updateMasterList,
        outcome
      )
    : outcome;
};
