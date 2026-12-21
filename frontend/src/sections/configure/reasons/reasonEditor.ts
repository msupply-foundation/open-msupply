import type { GraphqlResult } from '@/api/graphql';
import type { LocaleKey } from '@/intl';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralReasonOptionsResult,
  InsertCentralReasonOptionResult,
  InsertCentralReasonOptionVariables,
  UpdateCentralReasonOptionResult,
  UpdateCentralReasonOptionVariables,
} from './reasons.generated';

/*
 * Configure › Reasons — the editor's logic, pure so it is pinned by tests
 * (reasonEditor.test.ts): the types and their order, the list's filter and
 * order, the draft, what each save sends, and where each rule the server can
 * name shows its message.
 */

export type ReasonOption =
  CentralReasonOptionsResult['centralServer']['reasonOption']['reasonOptions']['nodes'][number];

export type ReasonType = ReasonOption['type'];

/** Every type, in the order the list and the pickers show them: stock
 *  movements first, then the variances, then vaccine wastage. */
export const REASON_TYPES: readonly ReasonType[] = [
  'POSITIVE_INVENTORY_ADJUSTMENT',
  'NEGATIVE_INVENTORY_ADJUSTMENT',
  'RETURN_REASON',
  'REQUISITION_LINE_VARIANCE',
  'SHIPMENT_VARIANCE',
  'OPEN_VIAL_WASTAGE',
  'CLOSED_VIAL_WASTAGE',
];

export const REASON_TYPE_LABEL_KEYS: Record<ReasonType, LocaleKey> = {
  POSITIVE_INVENTORY_ADJUSTMENT: 'configure.reasons.type.positive-adjustment',
  NEGATIVE_INVENTORY_ADJUSTMENT: 'configure.reasons.type.negative-adjustment',
  RETURN_REASON: 'configure.reasons.type.return',
  REQUISITION_LINE_VARIANCE: 'configure.reasons.type.requisition-variance',
  SHIPMENT_VARIANCE: 'configure.reasons.type.shipment-variance',
  OPEN_VIAL_WASTAGE: 'configure.reasons.type.open-vial-wastage',
  CLOSED_VIAL_WASTAGE: 'configure.reasons.type.closed-vial-wastage',
};

export const isReasonType = (value: string): value is ReasonType =>
  REASON_TYPES.some(type => type === value);

/** The list: one type, or every type (undefined), each type's reasons
 *  together in the types' order, then alphabetical. */
export const listedReasons = (
  reasons: readonly ReasonOption[],
  type: ReasonType | undefined
): ReasonOption[] =>
  reasons
    .filter(reason => type === undefined || reason.type === type)
    .sort(
      (a, b) =>
        REASON_TYPES.indexOf(a.type) - REASON_TYPES.indexOf(b.type) ||
        a.reason.localeCompare(b.reason)
    );

/** The fields the dialog edits. `isActive` only applies to an edit. */
export interface ReasonDraft {
  id: string;
  type: ReasonType;
  reason: string;
  isActive: boolean;
}

/** The form's fields a rule's message can go beside. */
export type ReasonField = 'type' | 'reason';

/** A new reason, of the type the list is showing (or the first type). */
export const newReasonDraft = (
  id: string,
  type: ReasonType | undefined
): ReasonDraft => ({
  id,
  type: type ?? REASON_TYPES[0] ?? 'POSITIVE_INVENTORY_ADJUSTMENT',
  reason: '',
  isActive: true,
});

export const draftFromReason = (reason: ReasonOption): ReasonDraft => ({
  id: reason.id,
  type: reason.type,
  reason: reason.reason,
  isActive: reason.isActive,
});

/** Save is offered once there is a reason (the server checks it too). */
export const canSaveReason = (draft: ReasonDraft): boolean =>
  draft.reason.trim().length > 0;

export const insertInput = (
  draft: ReasonDraft
): InsertCentralReasonOptionVariables['input'] => ({
  id: draft.id,
  type: draft.type,
  reason: draft.reason.trim(),
});

/** An edit sends only the fields that changed. */
export const updateInput = (
  reason: ReasonOption,
  draft: ReasonDraft
): UpdateCentralReasonOptionVariables['input'] => {
  const input: UpdateCentralReasonOptionVariables['input'] = { id: reason.id };
  if (draft.type !== reason.type) input.type = draft.type;
  const text = draft.reason.trim();
  if (text !== reason.reason) input.reason = text;
  if (draft.isActive !== reason.isActive) input.isActive = draft.isActive;
  return input;
};

export const INSERT_REASON_RULES: Record<
  ErrorTypename<
    InsertCentralReasonOptionResult['centralServer']['reasonOption']['insertReasonOption']
  >,
  ErrorRule<ReasonField>
> = {
  CentralReasonOptionReasonRequired: {
    field: 'reason',
    messageKey: 'configure.reasons.reason-required',
  },
  UniqueValueViolation: {
    field: 'reason',
    messageKey: 'configure.reasons.reason-taken',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.reasons.already-exists',
  },
};

export const UPDATE_REASON_RULES: Record<
  ErrorTypename<
    UpdateCentralReasonOptionResult['centralServer']['reasonOption']['updateReasonOption']
  >,
  ErrorRule<ReasonField>
> = {
  CentralReasonOptionReasonRequired: {
    field: 'reason',
    messageKey: 'configure.reasons.reason-required',
  },
  UniqueValueViolation: {
    field: 'reason',
    messageKey: 'configure.reasons.reason-taken',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.reasons.not-found',
  },
};

export const insertReasonOutcome = (
  result: GraphqlResult<InsertCentralReasonOptionResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.reasonOption.insertReasonOption,
    INSERT_REASON_RULES
  );

export const updateReasonOutcome = (
  result: GraphqlResult<UpdateCentralReasonOptionResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.reasonOption.updateReasonOption,
    UPDATE_REASON_RULES
  );
