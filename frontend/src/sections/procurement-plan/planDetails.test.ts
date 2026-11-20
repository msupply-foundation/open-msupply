import { describe, expect, it } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  confirmedNotice,
  fieldState,
  firstGapField,
  DEADLINE_FIELD,
  incotermOptions,
  internalDocumentsPanel,
  isRequiredToConfirm,
  methodChoice,
  methodChoiceLabel,
  methodOptions,
  nextItemsAction,
  periodPartValue,
  planDone,
  planStepFlag,
  planStepNote,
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
  updateInput,
  visiblePlanNotice,
  planNotice,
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

// Every detail locked at confirmation: all but the notes (editable until
// Finalised).
const LOCKED_AT_CONFIRMATION = PLAN_FIELDS.filter(f => f !== 'notes');

describe('OMS-REG-PRCM-PLN-02.10 after confirmation, the reference, description, method, Incoterm, workflow, category, dates and term are read only', () => {
  it('shows each as a read-only value from Confirmed to Finalised', () => {
    const fields: PlanField[] = [
      'reference',
      'description',
      'method',
      'incoterm',
      'category',
      'advertiseDate',
      'quoteDeadline',
      'term',
      'contractPeriod',
      'contractEndDate',
    ];
    for (const status of AFTER_PLANNING)
      for (const field of fields)
        expect(fieldState(field, status, true)).toBe('readOnly');
  });
});

describe('OMS-REG-PRCM-PLN-02.11 after confirmation, the sourcing type is read only', () => {
  // The Method field holds the sourcing type, so it locks with the method.
  it('shows the method, which holds the sourcing type, as a read-only value from Confirmed on', () => {
    for (const status of AFTER_PLANNING)
      expect(fieldState('method', status, true)).toBe('readOnly');
  });

  it('shows the method of a direct-contracting tender as Direct contracting', () => {
    expect(
      methodChoice({ sourcingType: 'DIRECT_CONTRACTING', method: null })
    ).toBe('DIRECT_CONTRACTING');
  });
});

describe('OMS-REG-PRCM-PLN-02.12 after confirmation and until the tender is finalised, the notes can be changed', () => {
  it('keeps the notes an input from Confirmed to Negotiation & Award', () => {
    for (const status of AFTER_PLANNING.filter(s => s !== 'FINALISED'))
      expect(fieldState('notes', status, true)).toBe('editable');
  });

  it('sends a notes change on its own', () => {
    expect(updateInput('t1', { field: 'notes', value: 'Call back' })).toEqual({
      id: 't1',
      notes: { value: 'Call back' },
    });
  });
});

describe('OMS-REG-PRCM-PLN-02.14 at Finalised, changing the notes is rejected', () => {
  it('shows the notes as a read-only value at Finalised', () => {
    expect(fieldState('notes', 'FINALISED', true)).toBe('readOnly');
  });

  it("shows the server's refusal at the notes", () => {
    expect(
      rejectionField(
        { __typename: 'TenderIsFinalised', description: 'Finalised' },
        'notes'
      )
    ).toBe('notes');
  });
});

describe('OMS-REG-PRCM-PLN-02.15 after the tender is returned to Planning, the details locked at confirmation can be changed again', () => {
  it('makes every detail an input again in Planning', () => {
    for (const field of PLAN_FIELDS)
      expect(fieldState(field, 'PLANNING', true)).toBe('editable');
  });
});

describe('OMS-REG-PRCM-PLN-02.17 after confirmation, the locked details are read-only values, with a notice saying what can still change', () => {
  it('shows every locked detail as a read-only value', () => {
    for (const status of AFTER_PLANNING)
      for (const field of LOCKED_AT_CONFIRMATION)
        expect(fieldState(field, status, true)).toBe('readOnly');
  });

  it('shows the notice from Confirmed to Negotiation & Award, not in Planning or at Finalised', () => {
    expect(showsConfirmedNotice('PLANNING')).toBe(false);
    expect(showsConfirmedNotice('FINALISED')).toBe(false);
    for (const status of STATUSES.slice(1, 6))
      expect(showsConfirmedNotice(status)).toBe(true);
  });

  it('says what can still change', () => {
    setDictionaries({ en: commonEn });
    setLocale('en');
    try {
      expect(confirmedNotice('ann', '1 Mar 2026')).toContain(
        'notes and internal documents can still change'
      );
    } finally {
      setDictionaries({});
    }
  });
});

describe('abilities', () => {
  it('makes every field read only without the create-and-edit ability', () => {
    for (const status of STATUSES)
      for (const field of PLAN_FIELDS)
        expect(fieldState(field, status, false)).toBe('readOnly');
  });
});

describe('OMS-REG-PRCM-03.1 changing a value that is read only at the tender status is rejected', () => {
  it('offers no input for a read-only value', () => {
    expect(fieldState('incoterm', 'CONFIRMED', true)).toBe('readOnly');
  });

  it("shows the server's read-only refusal at the field it names", () => {
    expect(
      rejectionField(
        {
          __typename: 'TenderFieldReadOnly',
          description: 'Read only',
          field: 'INCOTERM',
        },
        'description'
      )
    ).toBe('incoterm');
  });
});

describe('OMS-REG-PRCM-03.3 changing a value that is editable at the tender status succeeds', () => {
  it('offers the input and sends the change', () => {
    expect(fieldState('incoterm', 'PLANNING', true)).toBe('editable');
    expect(updateInput('t1', { field: 'incoterm', value: 'FOB' })).toEqual({
      id: 't1',
      incoterm: { value: 'FOB' },
    });
  });
});

describe("OMS-REG-PRCM-04.8 changing a tender's sourcing type during Planning succeeds", () => {
  it('offers the sourcing type in Planning, as the method, and sends the change', () => {
    expect(fieldState('method', 'PLANNING', true)).toBe('editable');
    expect(
      updateInput('t1', { field: 'method', value: 'DIRECT_CONTRACTING' })
    ).toEqual({ id: 't1', sourcingType: 'DIRECT_CONTRACTING' });
  });
});

describe('OMS-REG-PRCM-04.9 changing a tender to direct contracting while more than one supplier is invited is rejected', () => {
  it("shows the server's refusal at the method", () => {
    expect(
      rejectionField(
        {
          __typename: 'TooManySuppliersForDirectContracting',
          description: 'More than one supplier is invited',
        },
        'method'
      )
    ).toBe('method');
  });
});

describe('OMS-REG-PRCM-PLN-01.5, .21, .22 method, with Direct contracting as a choice', () => {
  it('offers RFQ, RFT and Direct contracting, which says what it means (.5)', () => {
    expect(methodOptions().map(o => o.value)).toEqual([
      'RFQ',
      'RFT',
      'DIRECT_CONTRACTING',
    ]);
    expect(methodOptions()[2]).toMatchObject({
      label: 'label.direct-contracting',
      description: 'tender.plan.direct-contracting-helper',
    });
  });
  it('shows Direct contracting for a direct-contracting tender, else its method', () => {
    expect(
      methodChoice({ sourcingType: 'DIRECT_CONTRACTING', method: null })
    ).toBe('DIRECT_CONTRACTING');
    expect(methodChoice({ sourcingType: 'COMPETITIVE', method: 'RFT' })).toBe(
      'RFT'
    );
    expect(methodChoice({ sourcingType: 'COMPETITIVE', method: null })).toBe(
      null
    );
    expect(methodChoiceLabel('DIRECT_CONTRACTING')).toBe(
      'label.direct-contracting'
    );
    expect(methodChoiceLabel('RFQ')).toBe('tender.plan.method-rfq');
  });
  it('sends Direct contracting as the sourcing type alone; the server clears the method (.21)', () => {
    expect(
      updateInput('t1', { field: 'method', value: 'DIRECT_CONTRACTING' })
    ).toEqual({ id: 't1', sourcingType: 'DIRECT_CONTRACTING' });
  });
  it('sends RFQ or RFT with a competitive sourcing type (.22)', () => {
    expect(updateInput('t1', { field: 'method', value: 'RFQ' })).toEqual({
      id: 't1',
      sourcingType: 'COMPETITIVE',
      method: { value: 'RFQ' },
    });
  });
  it('shows a refused sourcing change at the Method field', () => {
    expect(
      rejectionField(
        {
          __typename: 'TenderFieldReadOnly',
          description: 'x',
          field: 'SOURCING_TYPE',
        },
        'method'
      )
    ).toBe('method');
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

describe("OMS-REG-PRCM-PLN-01.14 the tab doesn't show the type", () => {
  it('has no type among its fields: every tender is Supplies', () => {
    expect(PLAN_FIELDS as readonly string[]).not.toContain('type');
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

describe('OMS-REG-PRCM-PLN-02.16 a field required to confirm is marked as required', () => {
  const planning = { status: 'PLANNING' } as const;
  it('marks the fields needed to confirm while planning', () => {
    const marked = PLAN_FIELDS.filter(f =>
      showsRequiredMark(f, planning, true)
    );
    expect(marked).toEqual([
      'description',
      'method',
      'term',
      'advertiseDate',
      'quoteDeadline',
      'incoterm',
    ]);
  });
  it('marks the method for direct contracting too: it is the choice', () => {
    expect(isRequiredToConfirm('method')).toBe(true);
  });
  it('marks nothing without the ability or after Planning', () => {
    for (const f of PLAN_FIELDS) {
      expect(showsRequiredMark(f, planning, false)).toBe(false);
      expect(showsRequiredMark(f, { status: 'CONFIRMED' }, true)).toBe(false);
    }
  });
});

describe('the required-mark line', () => {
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

describe('OMS-REG-PRCM-PLN-05.10 after confirmation, the line about the required mark is not shown', () => {
  it('shows the required-mark line in Planning only', () => {
    expect(showsRequiredLine('PLANNING')).toBe(true);
    for (const status of AFTER_PLANNING)
      expect(showsRequiredLine(status)).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-02.8, .9, .19 gaps, note and count', () => {
  const gaps: ConfirmGap[] = ['TERM', 'INCOTERM', 'RESPONSE_DEADLINE'];
  it('lists the missing details in field order, each with its field (.8)', () => {
    expect(planNotice(gaps)).toEqual({
      missing: [
        { field: 'term', label: 'label.term' },
        { field: 'quoteDeadline', label: 'tender.plan.quote-deadline' },
        { field: 'incoterm', label: 'tender.plan.incoterm' },
      ],
      deadlineOrder: false,
    });
    expect(firstGapField(gaps)).toBe('term');
  });
  it('words a deadline before the advertisement date as its own sentence, linked to the deadline (.8)', () => {
    expect(planNotice(['RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'])).toEqual({
      missing: [],
      deadlineOrder: true,
    });
    expect(DEADLINE_FIELD).toBe('quoteDeadline');
  });
  it('shows no note until the gaps are listed, and none once fixed (.8, .9)', () => {
    expect(visiblePlanNotice(false, 'PLANNING', gaps)).toBeUndefined();
    expect(visiblePlanNotice(true, 'PLANNING', gaps)?.missing).toHaveLength(3);
    expect(visiblePlanNotice(true, 'PLANNING', [])).toBeUndefined();
    expect(visiblePlanNotice(true, 'CONFIRMED', gaps)).toBeUndefined();
  });
  it('counts the gaps only once listed (.19)', () => {
    expect(planStepFlag(false, gaps)).toBeUndefined();
    expect(planStepFlag(true, gaps)?.count).toBe(3);
    expect(planStepFlag(true, [])).toBeUndefined();
  });
  it('words the step note as what is missing, then the deadline order', () => {
    setDictionaries({ en: commonEn });
    setLocale('en');
    try {
      expect(planStepNote(['INCOTERM'])).toBe('Incoterm not filled in');
      expect(
        planStepNote([
          'RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT',
          'METHOD',
          'DESCRIPTION',
          'NO_LINES',
        ])
      ).toBe(
        'Description, Method not filled in; Quote deadline is before the advertisement date'
      );
    } finally {
      setDictionaries({});
    }
  });
  it("is done once none of the plan's own gaps is left (S1 ticks)", () => {
    expect(planDone([])).toBe(true);
    expect(planDone(['NO_LINES', 'NO_INVITED_SUPPLIER'])).toBe(true);
    expect(planDone(['INCOTERM'])).toBe(false);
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

const BEFORE_FINALISED = STATUSES.filter(s => s !== 'FINALISED');

describe('OMS-REG-PRCM-PLN-03.3 after confirmation, uploading a document or version to Documents for suppliers is rejected', () => {
  it('offers no upload area for suppliers from Confirmed on', () => {
    for (const status of AFTER_PLANNING)
      expect(suppliersDocumentsPanel(status, true).canUpload).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-03.4 after confirmation, removing a version of a document for suppliers is rejected', () => {
  it('offers no remove on a document for suppliers from Confirmed on', () => {
    for (const status of AFTER_PLANNING)
      expect(suppliersDocumentsPanel(status, true).canRemove).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-03.5 after confirmation and until the tender is finalised, an internal document can be uploaded', () => {
  it('offers the internal upload area at every status before Finalised', () => {
    for (const status of BEFORE_FINALISED)
      expect(internalDocumentsPanel(status, true).canUpload).toBe(true);
  });
});

describe('OMS-REG-PRCM-PLN-03.8 after confirmation and until the tender is finalised, a version of an internal document can be removed', () => {
  it('offers remove on an internal document at every status before Finalised', () => {
    for (const status of BEFORE_FINALISED)
      expect(internalDocumentsPanel(status, true).canRemove).toBe(true);
  });
});

describe('OMS-REG-PRCM-PLN-03.6 at Finalised, uploading an internal document is rejected', () => {
  it('offers no internal upload area, nor remove, at Finalised', () => {
    expect(internalDocumentsPanel('FINALISED', true)).toEqual({
      canUpload: false,
      canRemove: false,
    });
  });
});

describe('OMS-REG-PRCM-PLN-03.9 after the tender is returned to Planning, a document for suppliers can be uploaded again', () => {
  it('offers the suppliers upload area and remove in Planning, with no locked line', () => {
    expect(suppliersDocumentsPanel('PLANNING', true)).toEqual({
      canUpload: true,
      canRemove: true,
    });
    // Returned to Planning: the confirmation is cleared, so no lock shows.
    expect(
      suppliersDocumentsLocked({ status: 'PLANNING', confirmedDatetime: null })
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-03.11 after confirmation and until the tender is finalised, Documents for suppliers shows no upload area, with a note that the documents are locked', () => {
  it('shows the locked line once the tender has been confirmed', () => {
    for (const status of AFTER_PLANNING.filter(s => s !== 'FINALISED'))
      expect(
        suppliersDocumentsLocked({
          status,
          confirmedDatetime: '2026-01-01T00:00:00Z',
        })
      ).toBe(true);
    expect(
      suppliersDocumentsLocked({ status: 'PLANNING', confirmedDatetime: null })
    ).toBe(false);
  });

  it('shows no locked line for a tender finalised from Planning, never sent', () => {
    expect(
      suppliersDocumentsLocked({ status: 'FINALISED', confirmedDatetime: null })
    ).toBe(false);
  });

  it('words the lock for Health Supply Hub when advertised through it', () => {
    expect(suppliersLockedText('HSH')).toBe('tender.plan.suppliers-locked-hsh');
    expect(suppliersLockedText('OTHER')).toBe('tender.plan.suppliers-locked');
  });
});

describe('OMS-REG-PRCM-PLN-03.13 at Finalised, Documents for suppliers shows no lock note of its own', () => {
  it('leaves the lock to the page notice once a confirmed tender is finalised', () => {
    expect(
      suppliersDocumentsLocked({
        status: 'FINALISED',
        confirmedDatetime: '2026-01-01T00:00:00Z',
      })
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-03.12 a user with only "view tenders" sees no upload area', () => {
  it('offers no upload or remove to a view-only user', () => {
    for (const status of STATUSES) {
      expect(internalDocumentsPanel(status, false)).toEqual({
        canUpload: false,
        canRemove: false,
      });
      expect(suppliersDocumentsPanel(status, false)).toEqual({
        canUpload: false,
        canRemove: false,
      });
    }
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
  it('sends the Incoterm, method and end date', () => {
    expect(updateInput('t', { field: 'incoterm', value: 'FOB' })).toEqual({
      id: 't',
      incoterm: { value: 'FOB' },
    });
    expect(updateInput('t', { field: 'method', value: 'RFT' })).toEqual({
      id: 't',
      sourcingType: 'COMPETITIVE',
      method: { value: 'RFT' },
    });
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
  it('requires the deadline to offer no time before the advertisement date', () => {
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
    expect(at('MethodNotAllowedForDirectContracting', 'description')).toBe(
      'method'
    );
    expect(at('TooManySuppliersForDirectContracting', 'method')).toBe('method');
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
