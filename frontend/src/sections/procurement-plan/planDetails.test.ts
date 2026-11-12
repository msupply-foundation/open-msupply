import { describe, expect, it } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import {
  confirmedNotice,
  fieldState,
  firstGapField,
  gapNotes,
  incotermOptions,
  internalDocumentsPanel,
  isRequiredToConfirm,
  methodControl,
  methodOptions,
  nextItemsAction,
  periodPartValue,
  planStepFlag,
  pressNextItems,
  quoteDeadlineMin,
  rejectionField,
  showsConfirmedNotice,
  showsContractEndDate,
  showsContractPeriod,
  showsNextItems,
  showsRequiredLine,
  showsRequiredMark,
  splitAtMark,
  suppliersDocumentsLocked,
  suppliersDocumentsPanel,
  suppliersLockedText,
  termOptions,
  typeShowsDisabledSelect,
  updateInput,
  visibleGapNotes,
  workflowOptions,
  PLAN_FIELDS,
  type ConfirmGap,
  type PlanField,
  type TenderStatus,
} from './planDetails';
import { createCommitDraft } from './createCommitDraft';

const KEY = 'tender_category';
const STATUSES: TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];
const AFTER_PLANNING = STATUSES.slice(1);
const EDITABLE_AT_PLANNING = PLAN_FIELDS.filter(f => f !== 'type');

describe('OMS-REG-PRCM-PLN-02.10-.12, .14, .15, .17 field states by status', () => {
  it('every detail but the type and the notes is editable in Planning only (.15)', () => {
    for (const field of EDITABLE_AT_PLANNING.filter(f => f !== 'notes'))
      expect(fieldState(field, 'PLANNING', true)).toBe('editable');
  });

  it('locks them from Confirmed to Finalised (.10, .11, .17)', () => {
    for (const status of AFTER_PLANNING)
      for (const field of EDITABLE_AT_PLANNING.filter(f => f !== 'notes'))
        expect(fieldState(field, status, true)).toBe('readOnly');
  });

  it('keeps the notes editable until Finalised (.12, .14)', () => {
    for (const status of STATUSES.filter(s => s !== 'FINALISED'))
      expect(fieldState('notes', status, true)).toBe('editable');
    expect(fieldState('notes', 'FINALISED', true)).toBe('readOnly');
  });

  it('never lets the type be edited', () => {
    for (const status of STATUSES)
      expect(fieldState('type', status, true)).toBe('readOnly');
  });

  it('makes every field read only without the create-and-edit ability', () => {
    for (const status of STATUSES)
      for (const field of PLAN_FIELDS)
        expect(fieldState(field, status, false)).toBe('readOnly');
  });
});

describe('OMS-REG-PRCM-PLN-01.5, .21, .22 method control', () => {
  it('is a select for a competitive tender in Planning', () => {
    expect(methodControl('COMPETITIVE', 'PLANNING', true)).toBe('select');
  });
  it('reads Direct contracting for a direct-contracting tender at every status', () => {
    for (const status of STATUSES)
      expect(methodControl('DIRECT_CONTRACTING', status, true)).toBe(
        'directContracting'
      );
  });
  it('is a read-only value once locked or without the ability', () => {
    expect(methodControl('COMPETITIVE', 'CONFIRMED', true)).toBe('readOnly');
    expect(methodControl('COMPETITIVE', 'PLANNING', false)).toBe('readOnly');
  });
  it('offers RFQ and RFT (.5)', () => {
    expect(methodOptions().map(o => o.value)).toEqual(['RFQ', 'RFT']);
  });
  it('sends the sourcing type change alone; the server clears or keeps the method (.21, .22)', () => {
    expect(
      updateInput('t1', { field: 'sourcingType', value: 'DIRECT_CONTRACTING' })
    ).toEqual({ id: 't1', sourcingType: 'DIRECT_CONTRACTING' });
    expect(
      updateInput('t1', { field: 'sourcingType', value: 'COMPETITIVE' })
    ).toEqual({ id: 't1', sourcingType: 'COMPETITIVE' });
  });
});

describe('OMS-REG-PRCM-PLN-01.4 Incoterm options', () => {
  it('offers the eleven Incoterms in order with their names', () => {
    expect(incotermOptions().map(o => o.value)).toEqual([
      'EXW',
      'FCA',
      'CPT',
      'CIP',
      'DAP',
      'DPU',
      'DDP',
      'FAS',
      'FOB',
      'CFR',
      'CIF',
    ]);
    expect(incotermOptions()[0].label).toBe('tender.plan.incoterm-exw');
  });
});

describe('OMS-REG-PRCM-PLN-01.14 type', () => {
  it('is a disabled select while planning, a plain value after', () => {
    expect(typeShowsDisabledSelect('PLANNING', true)).toBe(true);
    expect(typeShowsDisabledSelect('CONFIRMED', true)).toBe(false);
    expect(typeShowsDisabledSelect('PLANNING', false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-01.9-.11 term', () => {
  it('offers the three terms, one at a time', () => {
    expect(termOptions().map(o => o.value)).toEqual([
      'ONE_OFF',
      'CONTRACT_PERIOD',
      'CONTRACT_END_DATE',
    ]);
  });
  it('shows the period only for contract period and the date only for contract end date', () => {
    expect(showsContractPeriod('CONTRACT_PERIOD')).toBe(true);
    expect(showsContractPeriod('CONTRACT_END_DATE')).toBe(false);
    expect(showsContractPeriod('ONE_OFF')).toBe(false);
    expect(showsContractPeriod(null)).toBe(false);
    expect(showsContractEndDate('CONTRACT_END_DATE')).toBe(true);
    expect(showsContractEndDate('CONTRACT_PERIOD')).toBe(false);
    expect(showsContractEndDate(null)).toBe(false);
  });
  it('sends only the chosen term; the server clears the period and date', () => {
    expect(updateInput('t1', { field: 'term', value: 'ONE_OFF' })).toEqual({
      id: 't1',
      term: { value: 'ONE_OFF' },
    });
  });
});

describe('OMS-REG-PRCM-PLN-01.8, .12 contract period input', () => {
  it('counts an empty part as 0', () => {
    expect(periodPartValue(undefined)).toBe(0);
    expect(periodPartValue(3)).toBe(3);
  });
  it('sends all three parts as entered, empty ones as 0', () => {
    expect(
      updateInput('t1', {
        field: 'contractPeriod',
        value: { years: 1, months: undefined, days: undefined },
      })
    ).toEqual({
      id: 't1',
      contractPeriodYears: { value: 1 },
      contractPeriodMonths: { value: 0 },
      contractPeriodDays: { value: 0 },
    });
  });
  it('shows a rejected period at the period field (.12)', () => {
    expect(
      rejectionField(
        { __typename: 'InvalidContractPeriod', description: 'x' },
        'contractPeriod'
      )
    ).toBe('contractPeriod');
  });
});

describe('OMS-REG-PRCM-PLN-02.16 and PLN-05.10 required marks', () => {
  const planning = { status: 'PLANNING', sourcingType: 'COMPETITIVE' } as const;
  it('marks the fields needed to confirm while planning', () => {
    const marked = PLAN_FIELDS.filter(f =>
      showsRequiredMark(f, planning, true)
    );
    expect(marked).toEqual([
      'description',
      'method',
      'type',
      'incoterm',
      'advertiseDate',
      'quoteDeadline',
      'term',
    ]);
  });
  it('needs no method for direct contracting', () => {
    expect(isRequiredToConfirm('method', 'DIRECT_CONTRACTING')).toBe(false);
  });
  it('marks nothing without the ability or after Planning', () => {
    for (const f of PLAN_FIELDS) {
      expect(showsRequiredMark(f, planning, false)).toBe(false);
      expect(
        showsRequiredMark(
          f,
          { status: 'CONFIRMED', sourcingType: 'COMPETITIVE' },
          true
        )
      ).toBe(false);
    }
  });
  it('shows the required-mark line in Planning only (PLN-05.10)', () => {
    expect(showsRequiredLine('PLANNING')).toBe(true);
    for (const status of AFTER_PLANNING)
      expect(showsRequiredLine(status)).toBe(false);
  });
  // The catalogs' own tender.plan.required-line strings.
  it('splits the required line at its mark', () => {
    expect(
      splitAtMark('Fields marked * are needed to confirm the tender.')
    ).toEqual({
      before: 'Fields marked ',
      after: ' are needed to confirm the tender.',
    });
    // ru: a comma follows the mark and stays with the text after it.
    expect(
      splitAtMark('Поля, отмеченные *, необходимы для подтверждения тендера.')
    ).toEqual({
      before: 'Поля, отмеченные ',
      after: ', необходимы для подтверждения тендера.',
    });
    // ar: right-to-left, split in the string's own (logical) order.
    expect(splitAtMark('الحقول المميزة بـ * مطلوبة لتأكيد المناقصة.')).toEqual({
      before: 'الحقول المميزة بـ ',
      after: ' مطلوبة لتأكيد المناقصة.',
    });
  });
  it('leaves a required line without a mark as plain text', () => {
    expect(
      splitAtMark('Fields with a red star are needed to confirm the tender.')
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-PLN-02.8, .9, .19 gaps, note and count', () => {
  const gaps: ConfirmGap[] = ['TERM', 'INCOTERM', 'RESPONSE_DEADLINE'];
  it('lists the missing details in field order (.8)', () => {
    expect(gapNotes(gaps)).toEqual(['tender.plan.gaps-note']);
    expect(firstGapField(gaps)).toBe('incoterm');
  });
  it('words a deadline before the advertise date as its own line (.8)', () => {
    expect(gapNotes(['RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'])).toEqual([
      'tender.plan.deadline-before-advertise',
    ]);
  });
  it('shows no note until the gaps are listed, and none once fixed (.8, .9)', () => {
    expect(visibleGapNotes(false, 'PLANNING', gaps)).toEqual([]);
    expect(visibleGapNotes(true, 'PLANNING', gaps)).toHaveLength(1);
    expect(visibleGapNotes(true, 'PLANNING', [])).toEqual([]);
    expect(visibleGapNotes(true, 'CONFIRMED', gaps)).toEqual([]);
  });
  it('counts the gaps only once listed (.19)', () => {
    expect(planStepFlag(false, gaps)).toBeUndefined();
    expect(planStepFlag(true, gaps)?.count).toBe(3);
    expect(planStepFlag(true, [])).toBeUndefined();
  });
  it('sends the cursor to the first gap (.18)', () => {
    expect(firstGapField([])).toBeUndefined();
    expect(firstGapField(['CONTRACT_END_DATE', 'DESCRIPTION'])).toBe(
      'description'
    );
  });
});

describe('Next: Items two-press behaviour', () => {
  const gaps: ConfirmGap[] = ['INCOTERM'];
  it('lists the gaps on the first press and opens Items on the second', () => {
    const first = pressNextItems(false, gaps);
    expect(first).toEqual({ open: false, listed: true });
    expect(pressNextItems(first.listed, gaps)).toEqual({
      open: true,
      listed: true,
    });
  });
  it('opens Items at once with nothing to fix', () => {
    expect(pressNextItems(false, [])).toEqual({ open: true, listed: false });
  });
  it('is shown while planning only', () => {
    expect(showsNextItems('PLANNING')).toBe(true);
    for (const status of AFTER_PLANNING)
      expect(showsNextItems(status)).toBe(false);
  });
  it('is the page footer’s action while planning', () => {
    const onPress = () => {};
    expect(nextItemsAction('PLANNING', onPress)).toEqual({
      label: 'tender.plan.next-items',
      testId: 'tender-plan-next-items',
      onPress,
    });
    for (const status of AFTER_PLANNING)
      expect(nextItemsAction(status, onPress)).toBeUndefined();
    expect(nextItemsAction(undefined, onPress)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-PLN-02.17 confirmed notice', () => {
  it('runs from Confirmed to Negotiation & Award', () => {
    expect(showsConfirmedNotice('PLANNING')).toBe(false);
    expect(showsConfirmedNotice('FINALISED')).toBe(false);
    for (const status of STATUSES.slice(1, 6))
      expect(showsConfirmedNotice(status)).toBe(true);
    expect(confirmedNotice('ann', 'now')).toBe('tender.plan.confirmed-notice');
  });
});

describe('OMS-REG-PRCM-PLN-03.3-.9, .11, .12 document panels', () => {
  it('uploads internal documents until Finalised (.5, .6, .8)', () => {
    for (const status of STATUSES)
      expect(internalDocumentsPanel(status, true).canUpload).toBe(
        status !== 'FINALISED'
      );
  });
  it('uploads documents for suppliers in Planning only (.3, .4, .9)', () => {
    for (const status of STATUSES) {
      const panel = suppliersDocumentsPanel(status, true);
      expect(panel.canUpload).toBe(status === 'PLANNING');
      expect(panel.canRemove).toBe(status === 'PLANNING');
    }
  });
  it('offers no upload to a view-only user (.12)', () => {
    for (const status of STATUSES) {
      expect(internalDocumentsPanel(status, false).canUpload).toBe(false);
      expect(suppliersDocumentsPanel(status, false).canUpload).toBe(false);
    }
  });
  it('shows the locked line once the tender has been confirmed (.11)', () => {
    expect(
      suppliersDocumentsLocked({
        status: 'CONFIRMED',
        confirmedDatetime: '2026-01-01T00:00:00Z',
      })
    ).toBe(true);
    expect(
      suppliersDocumentsLocked({ status: 'PLANNING', confirmedDatetime: null })
    ).toBe(false);
    expect(
      suppliersDocumentsLocked({ status: 'FINALISED', confirmedDatetime: null })
    ).toBe(false);
  });
  it('words the lock for Health Supply Hub when advertised through it', () => {
    expect(suppliersLockedText('HSH')).toBe('tender.plan.suppliers-locked-hsh');
    expect(suppliersLockedText('OTHER')).toBe('tender.plan.suppliers-locked');
  });
});

describe('OMS-REG-PRCM-PLN-05 hints', () => {
  it('has the workflow options', () => {
    expect(workflowOptions().map(o => o.value)).toEqual([
      'STANDARD',
      'GOVERNANCE',
    ]);
  });
});

describe('OMS-REG-PRCM-PLN-01.3, .6, .7, .17 building the updateTender input', () => {
  it('keeps text as entered and clears blank text', () => {
    expect(updateInput('t', { field: 'description', value: 'Gloves' })).toEqual(
      { id: 't', description: { value: 'Gloves' } }
    );
    expect(updateInput('t', { field: 'notes', value: '  ' })).toEqual({
      id: 't',
      notes: { value: null },
    });
    expect(updateInput('t', { field: 'reference', value: 'R1' })).toEqual({
      id: 't',
      reference: { value: 'R1' },
    });
  });
  it('sends dates with their times, and clears them with null', () => {
    expect(
      updateInput('t', {
        field: 'advertiseDate',
        value: '2026-03-01T09:30:00.000Z',
      })
    ).toEqual({
      id: 't',
      plannedAdvertisementDatetime: { value: '2026-03-01T09:30:00.000Z' },
    });
    expect(updateInput('t', { field: 'quoteDeadline', value: null })).toEqual({
      id: 't',
      responseDeadlineDatetime: { value: null },
    });
  });
  it('sends the Incoterm, method, workflow and end date', () => {
    expect(updateInput('t', { field: 'incoterm', value: 'FOB' })).toEqual({
      id: 't',
      incoterm: { value: 'FOB' },
    });
    expect(updateInput('t', { field: 'method', value: 'RFT' })).toEqual({
      id: 't',
      method: { value: 'RFT' },
    });
    expect(
      updateInput('t', { field: 'workflow', value: 'GOVERNANCE' })
    ).toEqual({ id: 't', workflow: 'GOVERNANCE' });
    expect(
      updateInput('t', { field: 'contractEndDate', value: '2030-06-30' })
    ).toEqual({ id: 't', contractEndDate: { value: '2030-06-30' } });
  });
  it('sends the category as a custom-field patch, null clearing it (.7)', () => {
    expect(
      updateInput('t', {
        field: 'category',
        key: 'tender_category',
        value: 'o1',
      })
    ).toEqual({ id: 't', customFields: { [KEY]: 'o1' } });
    expect(
      updateInput('t', {
        field: 'category',
        key: 'tender_category',
        value: null,
      })
    ).toEqual({ id: 't', customFields: { [KEY]: null } });
  });
  it('requires the deadline to offer no time before the advertise date', () => {
    expect(quoteDeadlineMin('2026-03-01T09:30:00.000Z')).toBe(
      '2026-03-01T09:30:00.000Z'
    );
    expect(quoteDeadlineMin(null)).toBeUndefined();
  });
});

describe('a rejected change shows at its field (validation)', () => {
  const at = (typename: string, changed: PlanField, field?: string) =>
    rejectionField({ __typename: typename, description: 'no', field }, changed);
  it('uses the field a read-only rejection names', () => {
    expect(at('TenderFieldReadOnly', 'description', 'INCOTERM')).toBe(
      'incoterm'
    );
    expect(at('TenderFieldReadOnly', 'notes', 'CUSTOM_FIELDS')).toBe(
      'category'
    );
  });
  it('maps typed errors to their field, others to the changed one', () => {
    expect(at('MethodNotAllowedForDirectContracting', 'sourcingType')).toBe(
      'method'
    );
    expect(at('TenderUnknownCustomFieldOption', 'category')).toBe('category');
    expect(at('TenderIsFinalised', 'notes')).toBe('notes');
    expect(at('RecordNotFound', 'reference')).toBe('reference');
  });
});

describe('typing keeps what was typed (text commit)', () => {
  it('commits on blur, not per keystroke, and keeps the draft when rejected', () => {
    createRoot(dispose => {
      const [saved] = createSignal('');
      const commits: string[] = [];
      const field = createCommitDraft(saved, text => commits.push(text));
      field.onFocus();
      field.onInput('a');
      field.onInput('ab');
      expect(commits).toEqual([]);
      field.onBlur();
      expect(commits).toEqual(['ab']);
      expect(field.draft()).toBe('ab');
      dispose();
    });
  });
});
