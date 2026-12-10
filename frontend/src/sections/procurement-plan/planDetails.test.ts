import { describe, expect, it } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import commonPrs from '@/intl/locales/prs/common.json';
import {
  confirmedByText,
  contractPeriodHelp,
  fieldState,
  firstGapField,
  DEADLINE_FIELD,
  incotermOptions,
  internalDocumentsPanel,
  isRequiredToConfirm,
  basicsUpdateInput,
  changesInBasicsWindow,
  gapOpensBasicsWindow,
  nextItemsAction,
  planDone,
  planStepFlag,
  planStepNote,
  planAsChosen,
  pressNextItems,
  quoteDeadlineMin,
  rejectionField,
  showsContractEndDate,
  showsContractPeriod,
  showsNextItems,
  showsRequiredMark,
  suppliersDocumentsLocked,
  suppliersDocumentsPanel,
  suppliersLockedText,
  TERM_CHOICES,
  updateInput,
  visiblePlanNotice,
  planNotice,
  PLAN_FIELDS,
  type ConfirmGap,
  type PlanField,
  type TenderPlan,
  type TenderStatus,
} from './planDetails';
import { createCommitDraft } from './createCommitDraft';
import { methodChoice } from '../procurement/basics/tenderBasics';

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

describe('OMS-REG-PRCM-PLN-02.26 after confirmation, the locked details are read-only values', () => {
  it('shows every locked detail as a read-only value', () => {
    for (const status of AFTER_PLANNING)
      for (const field of LOCKED_AT_CONFIRMATION)
        expect(fieldState(field, status, true)).toBe('readOnly');
  });
});

describe('OMS-REG-PRCM-PLN-02.27 after confirmation, the description row says who confirmed the tender and when, in place of Edit', () => {
  const confirmed = {
    confirmedBy: { username: 'ann' },
    confirmedDatetime: '2026-11-26T02:38:00Z',
  };

  it('reads "Confirmed by user, date" at every status after Planning', () => {
    setDictionaries({ en: commonEn });
    setLocale('en');
    try {
      for (const status of AFTER_PLANNING) {
        const text = confirmedByText({ status, ...confirmed });
        expect(text).toMatch(/^Confirmed by ann, \d{1,2}\/\d{1,2}\/2026$/);
      }
    } finally {
      setDictionaries({});
    }
  });

  it('shows nothing while planning, including once returned to Planning', () => {
    expect(confirmedByText({ status: 'PLANNING', ...confirmed })).toBe(
      undefined
    );
  });

  it('shows nothing for a tender with no confirmation recorded', () => {
    expect(
      confirmedByText({
        status: 'CONFIRMED',
        confirmedBy: null,
        confirmedDatetime: null,
      })
    ).toBe(undefined);
  });

  it('reads "Confirmed date" when the user who confirmed it is not on this site', () => {
    setDictionaries({ en: commonEn });
    setLocale('en');
    try {
      expect(
        confirmedByText({
          status: 'CONFIRMED',
          confirmedBy: null,
          confirmedDatetime: confirmed.confirmedDatetime,
        })
      ).toMatch(/^Confirmed \d{1,2}\/\d{1,2}\/2026$/);
    } finally {
      setDictionaries({});
    }
  });

  it('never shows beside Edit: Edit is only offered while planning', () => {
    for (const status of AFTER_PLANNING)
      expect(fieldState('description', status, true)).not.toBe('editable');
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

const RFT_TENDER = {
  description: 'Gloves',
  sourcingType: 'COMPETITIVE',
  method: 'RFT',
} as const;

describe("OMS-REG-PRCM-04.8 changing a tender's sourcing type during Planning succeeds", () => {
  it('offers the sourcing type in Planning, as the method, and sends the change', () => {
    expect(fieldState('method', 'PLANNING', true)).toBe('editable');
    expect(
      basicsUpdateInput('t1', RFT_TENDER, {
        description: 'Gloves',
        method: 'DIRECT_CONTRACTING',
      })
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

describe('OMS-REG-PRCM-PLN-01.21, .22, .27 the Edit tender window changes the description and method', () => {
  it('sends Direct contracting as the sourcing type alone; the server clears the method (.21)', () => {
    expect(
      basicsUpdateInput('t1', RFT_TENDER, {
        description: 'Gloves',
        method: 'DIRECT_CONTRACTING',
      })
    ).toEqual({ id: 't1', sourcingType: 'DIRECT_CONTRACTING' });
  });
  it('sends RFQ or RFT with a competitive sourcing type (.22)', () => {
    expect(
      basicsUpdateInput(
        't1',
        {
          description: 'Gloves',
          sourcingType: 'DIRECT_CONTRACTING',
          method: null,
        },
        { description: 'Gloves', method: 'RFQ' }
      )
    ).toEqual({
      id: 't1',
      sourcingType: 'COMPETITIVE',
      method: { value: 'RFQ' },
    });
  });
  it('sends a changed description, trimmed, and only what changed (.27)', () => {
    expect(
      basicsUpdateInput('t1', RFT_TENDER, {
        description: ' Gloves 2027 ',
        method: 'RFT',
      })
    ).toEqual({ id: 't1', description: { value: 'Gloves 2027' } });
  });
  it('sends no term with a method change, so the server decides it (OMS-REG-PRCM-PLN-01.33, .34)', () => {
    const input = basicsUpdateInput('t1', RFT_TENDER, {
      description: 'Gloves',
      method: 'RFQ',
    });
    expect(input).not.toHaveProperty('term');
  });
  it('shows Direct contracting for a direct-contracting tender, else its method', () => {
    expect(
      methodChoice({ sourcingType: 'DIRECT_CONTRACTING', method: null })
    ).toBe('DIRECT_CONTRACTING');
    expect(methodChoice({ sourcingType: 'COMPETITIVE', method: 'RFT' })).toBe(
      'RFT'
    );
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

describe('OMS-REG-PRCM-PLN-01.9-.11, .35, .36 term', () => {
  it('offers the three terms, then No term, one at a time (.11, .36)', () => {
    expect(TERM_CHOICES.map(o => o.value)).toEqual([
      'ONE_OFF',
      'CONTRACT_PERIOD',
      'CONTRACT_END_DATE',
      'NO_TERM',
    ]);
    expect(TERM_CHOICES.map(o => o.label)).toEqual([
      'label.one-off-purchase',
      'tender.plan.term-contract-period',
      'tender.plan.term-contract-end-date',
      'tender.plan.term-none',
    ]);
    expect(TERM_CHOICES[3].testId).toBe('tender-plan-term-no-term');
  });
  it('sends No term as a term of its own; the server clears the period and date with it (.35)', () => {
    expect(updateInput('t1', { field: 'term', value: 'NO_TERM' })).toEqual({
      id: 't1',
      term: { value: 'NO_TERM' },
    });
    expect(showsContractPeriod('NO_TERM')).toBe(false);
    expect(showsContractEndDate('NO_TERM')).toBe(false);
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
  it('sends the period in months only', () => {
    expect(updateInput('t1', { field: 'contractPeriod', value: 30 })).toEqual({
      id: 't1',
      contractPeriodMonths: { value: 30 },
    });
  });
  it('clears the period when the box is emptied', () => {
    expect(
      updateInput('t1', { field: 'contractPeriod', value: undefined })
    ).toEqual({
      id: 't1',
      contractPeriodMonths: { value: null },
    });
  });
  it('helps with the entry under a year, then shows years and months', () => {
    setDictionaries({ en: commonEn });
    setLocale('en');
    try {
      expect(contractPeriodHelp(undefined)).toBe('e.g. 24 for 2 years');
      expect(contractPeriodHelp(11)).toBe('e.g. 24 for 2 years');
      expect(contractPeriodHelp(12)).toBe('1 year');
      expect(contractPeriodHelp(30)).toBe('2 years 6 months');
    } finally {
      setDictionaries({});
    }
  });
  it("writes the help's numbers in the language's own digits", () => {
    setDictionaries({ en: commonEn, prs: commonPrs });
    setLocale('prs');
    try {
      expect(contractPeriodHelp(undefined)).toBe('مثلاً ۲۴ برای ۲ سال');
      expect(contractPeriodHelp(30)).toBe('۲ سال ۶ ماه');
    } finally {
      setLocale('en');
      setDictionaries({});
    }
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
      'advertiseDate',
      'quoteDeadline',
      'incoterm',
      'term',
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

describe('OMS-REG-PRCM-PLN-02.8, .9, .19 gaps, note and count', () => {
  const gaps: ConfirmGap[] = [
    'CONTRACT_END_DATE',
    'INCOTERM',
    'RESPONSE_DEADLINE',
  ];
  it('lists the missing details in field order, each with its field (.8)', () => {
    expect(planNotice(gaps)).toEqual({
      missing: [
        { field: 'quoteDeadline', label: 'tender.plan.quote-deadline' },
        { field: 'incoterm', label: 'tender.plan.incoterm' },
        {
          field: 'contractEndDate',
          label: 'tender.plan.term-contract-end-date',
        },
      ],
      deadlineOrder: false,
    });
    expect(firstGapField(gaps)).toBe('quoteDeadline');
  });
  it('lists Term after the Incoterm while no term is chosen, and puts the cursor in it (OMS-REG-PRCM-PLN-02.29)', () => {
    expect(
      planNotice(['CONTRACT_END_DATE', 'TERM', 'INCOTERM']).missing
    ).toEqual([
      { field: 'incoterm', label: 'tender.plan.incoterm' },
      { field: 'term', label: 'label.term' },
      {
        field: 'contractEndDate',
        label: 'tender.plan.term-contract-end-date',
      },
    ]);
    expect(firstGapField(['TERM', 'NO_LINES'])).toBe('term');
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
        'Description and Method not filled in; Quote deadline is before the advertisement date'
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
  it('opens the Edit tender window for a missing description or method, else focuses a field (OMS-REG-PRCM-PLN-02.23)', () => {
    expect(gapOpensBasicsWindow(['INCOTERM', 'DESCRIPTION'], true)).toBe(true);
    expect(gapOpensBasicsWindow(['METHOD'], true)).toBe(true);
    expect(gapOpensBasicsWindow(['INCOTERM'], true)).toBe(false);
    expect(gapOpensBasicsWindow([], true)).toBe(false);
  });
  it('leaves the Edit tender window shut for a user who may confirm but not change the tender (OMS-REG-PRCM-PLN-02.24)', () => {
    expect(gapOpensBasicsWindow(['DESCRIPTION'], false)).toBe(false);
    expect(gapOpensBasicsWindow(['METHOD', 'INCOTERM'], false)).toBe(false);
  });
  it("sends the notice's Description and Method links to the Edit tender window, and the rest to their fields (OMS-REG-PRCM-10.16)", () => {
    expect(changesInBasicsWindow('description')).toBe(true);
    expect(changesInBasicsWindow('method')).toBe(true);
    for (const field of PLAN_FIELDS.filter(
      f => f !== 'description' && f !== 'method'
    ))
      expect(changesInBasicsWindow(field)).toBe(false);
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
  it('sends the Incoterm and end date', () => {
    expect(updateInput('t', { field: 'incoterm', value: 'FOB' })).toEqual({
      id: 't',
      incoterm: { value: 'FOB' },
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
  /** A box over a saved value the test changes, as a reload would. */
  const setup = () =>
    createRoot(dispose => {
      const [saved, setSaved] = createSignal('');
      const commits: string[] = [];
      let answer = Promise.resolve(false);
      const field = createCommitDraft(saved, text => {
        commits.push(text);
        return answer;
      });
      const answerWith = (kept: boolean) => {
        answer = Promise.resolve(kept);
      };
      return { field, saved, setSaved, commits, answerWith, dispose };
    });
  /** Lets a commit's answer land. */
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  /** Types `text` in the box and leaves it. */
  const enter = (field: ReturnType<typeof setup>['field'], text: string) => {
    field.onFocus();
    field.onInput(text);
    field.onBlur();
  };

  it('commits on blur, not per keystroke, and keeps the draft when rejected', async () => {
    const { field, commits, dispose } = setup();
    field.onFocus();
    field.onInput('a');
    field.onInput('ab');
    expect(commits).toEqual([]);
    field.onBlur();
    expect(commits).toEqual(['ab']);
    await settle();
    expect(field.draft()).toBe('ab');
    dispose();
  });

  it('follows the saved value while nothing typed is waiting (OMS-REG-PRCM-10.21)', () => {
    const { field, setSaved, dispose } = setup();
    setSaved('From the server');
    expect(field.draft()).toBe('From the server');
    dispose();
  });

  it('keeps a refused draft when the plan is read again, until a save of it is kept (OMS-REG-PRCM-10.21)', async () => {
    const { field, setSaved, commits, answerWith, dispose } = setup();
    enter(field, 'Refused');
    await settle();
    // Another field's save is kept, and the plan comes back with a different
    // value for this one: the box still holds what was typed.
    setSaved('Changed elsewhere');
    expect(field.draft()).toBe('Refused');
    // Leaving it again saves it again, and once kept it follows the server.
    answerWith(true);
    field.onFocus();
    field.onBlur();
    expect(commits).toEqual(['Refused', 'Refused']);
    setSaved('Refused');
    await settle();
    expect(field.draft()).toBe('Refused');
    setSaved('Changed later');
    expect(field.draft()).toBe('Changed later');
    dispose();
  });

  it("saves the server's value again when the user types it back after a refusal", async () => {
    const { field, setSaved, commits, answerWith, dispose } = setup();
    setSaved('Kept');
    enter(field, 'Refused');
    await settle();
    answerWith(true);
    enter(field, 'Kept');
    expect(commits).toEqual(['Refused', 'Kept']);
    await settle();
    setSaved('Changed elsewhere');
    expect(field.draft()).toBe('Changed elsewhere');
    dispose();
  });
});

describe('OMS-REG-PRCM-10.26 a field shows the latest choice at once (the plan as chosen)', () => {
  const plan: TenderPlan = {
    id: 't1',
    number: 1,
    status: 'PLANNING',
    type: 'SUPPLIES',
    sourcingType: 'COMPETITIVE',
    advertisingRoute: null,
    reference: 'REF',
    description: 'A tender',
    method: 'RFQ',
    incoterm: null,
    customFields: { [KEY]: 'old', other: 'kept' },
    plannedAdvertisementDatetime: null,
    responseDeadlineDatetime: null,
    term: null,
    contractPeriodYears: null,
    contractPeriodMonths: null,
    contractEndDate: null,
    notes: null,
    confirmedDatetime: null,
    confirmedBy: null,
    confirmGaps: [],
    hshUploadedDatetime: null,
  };

  it('returns the plan as it came while nothing is saving', () => {
    expect(planAsChosen(plan, [])).toBe(plan);
  });

  it('shows each choice still saving over the plan', () => {
    const shown = planAsChosen(plan, [
      { field: 'term', value: 'CONTRACT_PERIOD' },
      { field: 'incoterm', value: 'FOB' },
      { field: 'category', key: KEY, value: 'new' },
      { field: 'advertiseDate', value: '2026-12-01T00:00:00Z' },
      { field: 'quoteDeadline', value: '2026-12-10T00:00:00Z' },
      { field: 'contractEndDate', value: '2027-12-31' },
    ]);
    expect(shown).toMatchObject({
      term: 'CONTRACT_PERIOD',
      incoterm: 'FOB',
      customFields: { [KEY]: 'new', other: 'kept' },
      plannedAdvertisementDatetime: '2026-12-01T00:00:00Z',
      responseDeadlineDatetime: '2026-12-10T00:00:00Z',
      contractEndDate: '2027-12-31',
    });
    // The server's plan isn't changed.
    expect(plan.term).toBeNull();
  });

  it('leaves the boxes that hold what is typed to show their own text', () => {
    expect(
      planAsChosen(plan, [
        { field: 'reference', value: 'typed' },
        { field: 'notes', value: 'typed' },
        { field: 'contractPeriod', value: 12 },
      ])
    ).toEqual(plan);
  });
});
