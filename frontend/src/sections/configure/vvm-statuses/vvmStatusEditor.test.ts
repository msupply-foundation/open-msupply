import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  InsertCentralVvmStatusResult,
  UpdateCentralVvmStatusResult,
} from './vvmStatuses.generated';
import {
  canSaveVvmStatus,
  draftFromVvmStatus,
  insertInput,
  insertVvmStatusOutcome,
  newVvmStatusDraft,
  nextPriority,
  offeredReasons,
  sortedVvmStatuses,
  updateInput,
  updateVvmStatusOutcome,
  type VvmReason,
  type VvmStatus,
} from './vvmStatusEditor';

const stage1: VvmStatus = {
  id: 'vvm1',
  description: 'Stage 1',
  code: 'VVM1',
  priority: 1,
  unusable: false,
  reasonId: null,
  isActive: true,
};
const stage3: VvmStatus = {
  id: 'vvm3',
  description: 'Stage 3',
  code: 'VVM3',
  priority: 3,
  unusable: true,
  reasonId: 'heat',
  isActive: true,
};
const stage2: VvmStatus = {
  id: 'vvm2',
  description: 'Stage 2',
  code: 'VVM2',
  priority: 2,
  unusable: false,
  reasonId: null,
  isActive: false,
};

const heat: VvmReason = {
  id: 'heat',
  type: 'NEGATIVE_INVENTORY_ADJUSTMENT',
  reason: 'Heat exposure',
  isActive: true,
};
const old: VvmReason = {
  id: 'old',
  type: 'NEGATIVE_INVENTORY_ADJUSTMENT',
  reason: 'Discarded (old)',
  isActive: false,
};
const damaged: VvmReason = {
  id: 'damaged',
  type: 'CLOSED_VIAL_WASTAGE',
  reason: 'Damaged',
  isActive: true,
};

const insertResult = (
  insertVvmStatus: InsertCentralVvmStatusResult['centralServer']['vvmStatus']['insertVvmStatus']
): GraphqlResult<InsertCentralVvmStatusResult> => ({
  kind: 'success',
  data: { centralServer: { vvmStatus: { insertVvmStatus } } },
});
const updateResult = (
  updateVvmStatus: UpdateCentralVvmStatusResult['centralServer']['vvmStatus']['updateVvmStatus']
): GraphqlResult<UpdateCentralVvmStatusResult> => ({
  kind: 'success',
  data: { centralServer: { vvmStatus: { updateVvmStatus } } },
});

describe('the list', () => {
  it('shows statuses by priority', () => {
    expect(sortedVvmStatuses([stage3, stage1, stage2]).map(s => s.id)).toEqual([
      'vvm1',
      'vvm2',
      'vvm3',
    ]);
  });

  it('puts a new status after the last in priority', () => {
    expect(nextPriority([stage3, stage1])).toBe(4);
    expect(nextPriority([])).toBe(1);
  });
});

describe('the reasons offered', () => {
  it('offers the active reasons, alphabetical', () => {
    expect(offeredReasons([heat, old, damaged], null).map(r => r.id)).toEqual([
      'damaged',
      'heat',
    ]);
  });

  it('keeps offering the linked reason after it was made inactive', () => {
    expect(offeredReasons([heat, old], 'old').map(r => r.id)).toEqual([
      'old',
      'heat',
    ]);
  });
});

describe('adding a VVM status', () => {
  it('needs a description, a code and a priority', () => {
    const draft = newVvmStatusDraft('new', 4);
    expect(canSaveVvmStatus(draft)).toBe(false);
    expect(
      canSaveVvmStatus({ ...draft, description: 'Stage 4', code: 'VVM4' })
    ).toBe(true);
    expect(canSaveVvmStatus({ ...draft, description: ' ', code: 'VVM4' })).toBe(
      false
    );
    expect(
      canSaveVvmStatus({ ...draft, description: 'Stage 4', code: '' })
    ).toBe(false);
    expect(
      canSaveVvmStatus({
        ...draft,
        description: 'Stage 4',
        code: 'VVM4',
        priority: undefined,
      })
    ).toBe(false);
  });

  it('is usable, with no reason, unless chosen', () => {
    expect(newVvmStatusDraft('new', 4)).toMatchObject({
      unusable: false,
      reasonId: null,
      priority: 4,
    });
  });

  it('sends what was entered, trimmed', () => {
    expect(
      insertInput({
        ...newVvmStatusDraft('new', 4),
        description: ' Stage 4 ',
        code: ' VVM4 ',
        unusable: true,
        reasonId: 'heat',
      })
    ).toEqual({
      id: 'new',
      description: 'Stage 4',
      code: 'VVM4',
      priority: 4,
      unusable: true,
      reasonId: 'heat',
    });
  });
});

describe('changing a VVM status', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(stage1, draftFromVvmStatus(stage1))).toEqual({
      id: 'vvm1',
    });
    expect(
      updateInput(stage1, { ...draftFromVvmStatus(stage1), priority: 5 })
    ).toEqual({ id: 'vvm1', priority: 5 });
    expect(
      updateInput(stage1, { ...draftFromVvmStatus(stage1), unusable: true })
    ).toEqual({ id: 'vvm1', unusable: true });
  });

  it('links a reason, and clears one by sending null', () => {
    expect(
      updateInput(stage1, { ...draftFromVvmStatus(stage1), reasonId: 'heat' })
    ).toEqual({ id: 'vvm1', reasonId: { value: 'heat' } });
    expect(
      updateInput(stage3, { ...draftFromVvmStatus(stage3), reasonId: null })
    ).toEqual({ id: 'vvm3', reasonId: { value: null } });
  });

  it('makes a status inactive, or active again', () => {
    expect(
      updateInput(stage2, { ...draftFromVvmStatus(stage2), isActive: true })
    ).toEqual({ id: 'vvm2', isActive: true });
    expect(
      updateInput(stage1, { ...draftFromVvmStatus(stage1), isActive: false })
    ).toEqual({ id: 'vvm1', isActive: false });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the status comes back', () => {
    expect(
      insertVvmStatusOutcome(
        insertResult({ __typename: 'CentralVVMStatusNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts each field rule beside its field', () => {
    const refused = (
      typename: Extract<
        UpdateCentralVvmStatusResult['centralServer']['vvmStatus']['updateVvmStatus'],
        { __typename: 'UpdateCentralVVMStatusError' }
      >['error']['__typename']
    ) =>
      updateVvmStatusOutcome(
        updateResult({
          __typename: 'UpdateCentralVVMStatusError',
          error: { __typename: typename, description: '' },
        })
      );
    expect(refused('CentralVVMStatusDescriptionRequired')).toMatchObject({
      field: 'description',
      messageKey: 'configure.vvm-statuses.description-required',
    });
    expect(refused('CentralVVMStatusCodeRequired')).toMatchObject({
      field: 'code',
      messageKey: 'configure.vvm-statuses.code-required',
    });
    expect(refused('UniqueValueViolation')).toMatchObject({
      field: 'code',
      messageKey: 'configure.vvm-statuses.code-taken',
    });
    expect(refused('CentralVVMStatusReasonNotFound')).toMatchObject({
      field: 'reason',
      messageKey: 'configure.vvm-statuses.reason-not-found',
    });
    expect(refused('RecordNotFound')).toMatchObject({
      field: 'form',
      messageKey: 'configure.vvm-statuses.not-found',
    });
  });

  it('puts a status added twice in the banner', () => {
    expect(
      insertVvmStatusOutcome(
        insertResult({
          __typename: 'InsertCentralVVMStatusError',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        })
      )
    ).toMatchObject({
      field: 'form',
      messageKey: 'configure.vvm-statuses.already-exists',
    });
  });
});
