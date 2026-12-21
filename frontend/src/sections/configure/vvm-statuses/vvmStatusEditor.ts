import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralVvmStatusReasonsResult,
  CentralVvmStatusesResult,
  InsertCentralVvmStatusResult,
  InsertCentralVvmStatusVariables,
  UpdateCentralVvmStatusResult,
  UpdateCentralVvmStatusVariables,
} from './vvmStatuses.generated';

/*
 * Configure › VVM statuses — the editor's logic, pure so it is pinned by tests
 * (vvmStatusEditor.test.ts): the list's order, the reasons a status can be
 * linked to, the draft, what each save sends, and where each rule the server
 * can name shows its message.
 */

export type VvmStatus =
  CentralVvmStatusesResult['centralServer']['vvmStatus']['vvmStatuses']['nodes'][number];

export type VvmReason =
  CentralVvmStatusReasonsResult['centralServer']['reasonOption']['reasonOptions']['nodes'][number];

/** The fields the dialog edits. `priority` is undefined while its box is
 *  empty; `reasonId` is null for no linked reason; `isActive` only applies to
 *  an edit. */
export interface VvmStatusDraft {
  id: string;
  description: string;
  code: string;
  priority: number | undefined;
  unusable: boolean;
  reasonId: string | null;
  isActive: boolean;
}

/** The form's fields a rule's message can go beside. */
export type VvmStatusField = 'description' | 'code' | 'priority' | 'reason';

/** The list: by priority (the order stock is picked in), then code. */
export const sortedVvmStatuses = (
  statuses: readonly VvmStatus[]
): VvmStatus[] =>
  [...statuses].sort(
    (a, b) => a.priority - b.priority || a.code.localeCompare(b.code)
  );

/** A new status goes after the last one in priority. */
export const nextPriority = (statuses: readonly VvmStatus[]): number =>
  statuses.reduce((max, status) => Math.max(max, status.priority), 0) + 1;

/** The reasons offered for a status: the active ones, plus the one it is
 *  linked to now even if that one was made inactive (so it still shows). */
export const offeredReasons = (
  reasons: readonly VvmReason[],
  linkedId: string | null
): VvmReason[] =>
  reasons
    .filter(reason => reason.isActive || reason.id === linkedId)
    .sort((a, b) => a.reason.localeCompare(b.reason));

export const newVvmStatusDraft = (
  id: string,
  priority: number
): VvmStatusDraft => ({
  id,
  description: '',
  code: '',
  priority,
  unusable: false,
  reasonId: null,
  isActive: true,
});

export const draftFromVvmStatus = (status: VvmStatus): VvmStatusDraft => ({
  id: status.id,
  description: status.description,
  code: status.code,
  priority: status.priority,
  unusable: status.unusable,
  reasonId: status.reasonId,
  isActive: status.isActive,
});

/** Save is offered once there is a description, a code and a priority (the
 *  server checks the first two too). */
export const canSaveVvmStatus = (draft: VvmStatusDraft): boolean =>
  draft.description.trim().length > 0 &&
  draft.code.trim().length > 0 &&
  draft.priority !== undefined;

export const insertInput = (
  draft: VvmStatusDraft
): InsertCentralVvmStatusVariables['input'] => ({
  id: draft.id,
  description: draft.description.trim(),
  code: draft.code.trim(),
  priority: draft.priority ?? 0,
  unusable: draft.unusable,
  reasonId: draft.reasonId,
});

/** An edit sends only the fields that changed. The linked reason is cleared
 *  by sending it as null. */
export const updateInput = (
  status: VvmStatus,
  draft: VvmStatusDraft
): UpdateCentralVvmStatusVariables['input'] => {
  const input: UpdateCentralVvmStatusVariables['input'] = { id: status.id };
  const description = draft.description.trim();
  if (description !== status.description) input.description = description;
  const code = draft.code.trim();
  if (code !== status.code) input.code = code;
  if (draft.priority !== undefined && draft.priority !== status.priority)
    input.priority = draft.priority;
  if (draft.unusable !== status.unusable) input.unusable = draft.unusable;
  if (draft.reasonId !== status.reasonId)
    input.reasonId = { value: draft.reasonId };
  if (draft.isActive !== status.isActive) input.isActive = draft.isActive;
  return input;
};

export const INSERT_VVM_STATUS_RULES: Record<
  ErrorTypename<
    InsertCentralVvmStatusResult['centralServer']['vvmStatus']['insertVvmStatus']
  >,
  ErrorRule<VvmStatusField>
> = {
  CentralVVMStatusDescriptionRequired: {
    field: 'description',
    messageKey: 'configure.vvm-statuses.description-required',
  },
  CentralVVMStatusCodeRequired: {
    field: 'code',
    messageKey: 'configure.vvm-statuses.code-required',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.vvm-statuses.code-taken',
  },
  CentralVVMStatusReasonNotFound: {
    field: 'reason',
    messageKey: 'configure.vvm-statuses.reason-not-found',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.vvm-statuses.already-exists',
  },
};

export const UPDATE_VVM_STATUS_RULES: Record<
  ErrorTypename<
    UpdateCentralVvmStatusResult['centralServer']['vvmStatus']['updateVvmStatus']
  >,
  ErrorRule<VvmStatusField>
> = {
  CentralVVMStatusDescriptionRequired: {
    field: 'description',
    messageKey: 'configure.vvm-statuses.description-required',
  },
  CentralVVMStatusCodeRequired: {
    field: 'code',
    messageKey: 'configure.vvm-statuses.code-required',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.vvm-statuses.code-taken',
  },
  CentralVVMStatusReasonNotFound: {
    field: 'reason',
    messageKey: 'configure.vvm-statuses.reason-not-found',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.vvm-statuses.not-found',
  },
};

export const insertVvmStatusOutcome = (
  result: GraphqlResult<InsertCentralVvmStatusResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.vvmStatus.insertVvmStatus,
    INSERT_VVM_STATUS_RULES
  );

export const updateVvmStatusOutcome = (
  result: GraphqlResult<UpdateCentralVvmStatusResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.vvmStatus.updateVvmStatus,
    UPDATE_VVM_STATUS_RULES
  );
