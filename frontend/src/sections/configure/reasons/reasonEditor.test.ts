import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  InsertCentralReasonOptionResult,
  UpdateCentralReasonOptionResult,
} from './reasons.generated';
import {
  canSaveReason,
  draftFromReason,
  insertInput,
  insertReasonOutcome,
  isReasonType,
  listedReasons,
  newReasonDraft,
  REASON_TYPE_LABEL_KEYS,
  REASON_TYPES,
  updateInput,
  updateReasonOutcome,
  type ReasonOption,
} from './reasonEditor';

const damaged: ReasonOption = {
  id: 'damaged',
  type: 'NEGATIVE_INVENTORY_ADJUSTMENT',
  reason: 'Damaged',
  isActive: true,
};
const expired: ReasonOption = {
  id: 'expired',
  type: 'NEGATIVE_INVENTORY_ADJUSTMENT',
  reason: 'Expired',
  isActive: false,
};
const found: ReasonOption = {
  id: 'found',
  type: 'POSITIVE_INVENTORY_ADJUSTMENT',
  reason: 'Found',
  isActive: true,
};
const broken: ReasonOption = {
  id: 'broken',
  type: 'CLOSED_VIAL_WASTAGE',
  reason: 'Broken vial',
  isActive: true,
};

const insertResult = (
  insertReasonOption: InsertCentralReasonOptionResult['centralServer']['reasonOption']['insertReasonOption']
): GraphqlResult<InsertCentralReasonOptionResult> => ({
  kind: 'success',
  data: { centralServer: { reasonOption: { insertReasonOption } } },
});
const updateResult = (
  updateReasonOption: UpdateCentralReasonOptionResult['centralServer']['reasonOption']['updateReasonOption']
): GraphqlResult<UpdateCentralReasonOptionResult> => ({
  kind: 'success',
  data: { centralServer: { reasonOption: { updateReasonOption } } },
});

describe('the types', () => {
  it('covers every type the server has, each with a label', () => {
    expect([...REASON_TYPES].sort()).toEqual(
      Object.keys(REASON_TYPE_LABEL_KEYS).sort()
    );
    expect(REASON_TYPES).toHaveLength(7);
  });

  it('knows a type from any other value', () => {
    expect(isReasonType('RETURN_REASON')).toBe(true);
    expect(isReasonType('all')).toBe(false);
  });
});

describe('the list', () => {
  it("keeps each type's reasons together, in the types' order, alphabetical within", () => {
    expect(
      listedReasons([broken, expired, found, damaged], undefined).map(r => r.id)
    ).toEqual(['found', 'damaged', 'expired', 'broken']);
  });

  it('narrows to one type, inactive reasons included', () => {
    expect(
      listedReasons(
        [broken, expired, found, damaged],
        'NEGATIVE_INVENTORY_ADJUSTMENT'
      ).map(r => r.id)
    ).toEqual(['damaged', 'expired']);
    expect(listedReasons([found], 'RETURN_REASON')).toEqual([]);
  });
});

describe('adding a reason', () => {
  it('starts as the type the list is showing, or the first type', () => {
    expect(newReasonDraft('new', 'SHIPMENT_VARIANCE').type).toBe(
      'SHIPMENT_VARIANCE'
    );
    expect(newReasonDraft('new', undefined).type).toBe(REASON_TYPES[0]);
  });

  it('needs a reason that is not blank', () => {
    expect(canSaveReason(newReasonDraft('new', undefined))).toBe(false);
    expect(
      canSaveReason({ ...newReasonDraft('new', undefined), reason: '  ' })
    ).toBe(false);
    expect(
      canSaveReason({ ...newReasonDraft('new', undefined), reason: 'Lost' })
    ).toBe(true);
  });

  it('sends the type and the trimmed reason', () => {
    expect(
      insertInput({
        ...newReasonDraft('new', 'RETURN_REASON'),
        reason: ' Wrong item ',
      })
    ).toEqual({ id: 'new', type: 'RETURN_REASON', reason: 'Wrong item' });
  });
});

describe('changing a reason', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(damaged, draftFromReason(damaged))).toEqual({
      id: 'damaged',
    });
    expect(
      updateInput(damaged, { ...draftFromReason(damaged), reason: 'Broken' })
    ).toEqual({ id: 'damaged', reason: 'Broken' });
    expect(
      updateInput(damaged, {
        ...draftFromReason(damaged),
        type: 'OPEN_VIAL_WASTAGE',
      })
    ).toEqual({ id: 'damaged', type: 'OPEN_VIAL_WASTAGE' });
  });

  it('makes a reason inactive, or active again', () => {
    expect(
      updateInput(damaged, { ...draftFromReason(damaged), isActive: false })
    ).toEqual({ id: 'damaged', isActive: false });
    expect(
      updateInput(expired, { ...draftFromReason(expired), isActive: true })
    ).toEqual({ id: 'expired', isActive: true });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the reason comes back', () => {
    expect(
      insertReasonOutcome(
        insertResult({ __typename: 'CentralReasonOptionNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts a missing or repeated reason beside Reason', () => {
    expect(
      insertReasonOutcome(
        insertResult({
          __typename: 'InsertCentralReasonOptionError',
          error: {
            __typename: 'CentralReasonOptionReasonRequired',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'reason',
      messageKey: 'configure.reasons.reason-required',
    });
    expect(
      updateReasonOutcome(
        updateResult({
          __typename: 'UpdateCentralReasonOptionError',
          error: { __typename: 'UniqueValueViolation', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'reason',
      messageKey: 'configure.reasons.reason-taken',
    });
  });

  it('puts a rule about the whole reason in the banner', () => {
    expect(
      insertReasonOutcome(
        insertResult({
          __typename: 'InsertCentralReasonOptionError',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        })
      )
    ).toMatchObject({
      field: 'form',
      messageKey: 'configure.reasons.already-exists',
    });
    expect(
      updateReasonOutcome(
        updateResult({
          __typename: 'UpdateCentralReasonOptionError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toMatchObject({
      field: 'form',
      messageKey: 'configure.reasons.not-found',
    });
  });
});
