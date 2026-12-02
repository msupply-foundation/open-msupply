import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import type { TenderLine } from '../procurement-items/itemsList';
import {
  firstGapField,
  planStepFlag,
  pressNextItems,
  type ConfirmGap,
} from '../procurement-plan/planDetails';
import {
  canPressConfirm,
  cannotConfirmMessage,
  confirmGapLines,
  confirmSummary,
  gapLinkSearch,
  listsSourceGap,
  openingStepFlags,
  hasSourceGap,
  reviewLinkSearch,
  reviewSourceLink,
  routeSummary,
  sourceGapStillListed,
  sourceStepFlag,
  showsSourceStepNote,
  type ConfirmPermission,
  type ConfirmSupplier,
  type ConfirmTender,
  type GapLine,
} from './confirmWindow';
import { confirmPlacement } from './routeChoice';
import { moveOutcome } from './statusMoves';

/*
 * The Confirm window (spec/procurement/sourcing ui-surface SR7): t() returns
 * the key under vitest, so each line is checked by its key and values, and
 * the English catalogue for its words.
 */

const en = commonEn as Record<string, string>;

const line = (id: string, extra: Partial<TenderLine> = {}): TenderLine => ({
  id,
  tenderId: 't1',
  lineNumber: 1,
  itemId: `item-${id}`,
  itemCode: `C-${id}`,
  itemName: `Item ${id}`,
  unitName: 'Tablet',
  productSpecifications: null,
  packSize: 10,
  numberOfPacks: 5,
  totalQuantity: 50,
  supplyConditions: null,
  internalComment: null,
  estimatedPricePerUnit: null,
  isIncomplete: false,
  isDuplicate: false,
  duplicateLineNumbers: [],
  ...extra,
});

const tender = (extra: Partial<ConfirmTender> = {}): ConfirmTender => ({
  id: 't1',
  status: 'PLANNING',
  reference: 'MOH/2027/04',
  description: 'Antibiotics 2027',
  sourcingType: 'COMPETITIVE',
  advertisingRoute: 'OTHER',
  method: 'RFQ',
  incoterm: 'CIF',
  customFields: null,
  plannedAdvertisementDatetime: '2027-02-01T09:00:00Z',
  responseDeadlineDatetime: '2027-03-01T10:00:00Z',
  term: 'ONE_OFF',
  contractPeriodYears: null,
  contractPeriodMonths: null,
  contractEndDate: null,
  confirmGaps: [],
  documents: [],
  ...extra,
});

const supplier = (id: string, name: string): ConfirmSupplier => ({
  id,
  supplier: { id: `name-${id}`, code: `S-${id}`, name },
});

const can: ConfirmPermission = {
  __typename: 'TenderConfirmPermissionNode',
  canConfirm: true,
  reason: null,
};
const noAbility: ConfirmPermission = {
  __typename: 'TenderConfirmPermissionNode',
  canConfirm: false,
  reason: 'NO_CONFIRM_ABILITY',
};
const ownTender: ConfirmPermission = {
  __typename: 'TenderConfirmPermissionNode',
  canConfirm: false,
  reason: 'OWN_TENDER',
};

const COMPLETE = [line('1')];

/** The Plan gap's named fields, as the window lists them. */
const planFields = (gaps: ConfirmGap[]): string | undefined =>
  confirmGapLines(gaps, COMPLETE).find(
    (gap: GapLine) => gap.key === 'tender.sourcing.gap-plan-missing'
  )?.vars?.fields;

describe('OMS-REG-PRCM-SRC-04.3 the Confirm window lists every page’s gaps, each starting with its page’s name', () => {
  const gaps: ConfirmGap[] = [
    'INCOTERM',
    'RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT',
    'NO_LINES',
    'NO_INVITED_SUPPLIER',
  ];

  it('lists the Plan’s, then the Items tab’s, then Source’s', () => {
    expect(confirmGapLines(gaps, []).map(gap => [gap.step, gap.key])).toEqual([
      ['plan', 'tender.sourcing.gap-plan-missing'],
      ['plan', 'tender.sourcing.gap-plan-deadline'],
      ['items', 'tender.sourcing.gap-items'],
      ['source', 'tender.sourcing.gap-source'],
    ]);
  });

  it('starts each line with its page’s name', () => {
    expect(en['tender.sourcing.gap-plan-missing']).toBe(
      'Plan: {{fields}} not filled in'
    );
    expect(en['tender.sourcing.gap-plan-deadline']).toMatch(/^Plan: /);
    expect(en['tender.sourcing.gap-items']).toBe('Items: {{gap}}');
    expect(en['tender.sourcing.gap-source']).toBe('Source: No suppliers added');
  });

  it('words the Items gaps as the Items tab does', () => {
    expect(confirmGapLines(['NO_LINES'], [])[0]?.vars).toEqual({
      gap: 'tender.items.gap-none-added',
    });
    const incomplete = [
      line('1', { isIncomplete: true, totalQuantity: null }),
      line('2', { isIncomplete: true, totalQuantity: null }),
      line('3'),
    ];
    expect(confirmGapLines(['INCOMPLETE_LINES'], incomplete)).toEqual([
      {
        step: 'items',
        key: 'tender.sourcing.gap-items',
        vars: { gap: 'tender.items.gap-missing-quantity' },
      },
    ]);
    expect(en['tender.items.gap-none-added']).toBe('none added');
  });

  it('lists nothing when no page holds a gap', () => {
    expect(confirmGapLines([], COMPLETE)).toEqual([]);
  });
});

describe('OMS-REG-PRCM-SRC-04.4 following the Source gap opens the Source tab with its step note showing', () => {
  it('links to the Source tab with its gaps listed', () => {
    expect(gapLinkSearch('source')).toEqual({ tab: 'source', gaps: '1' });
  });

  it('shows the step note on arrival while no supplier is invited', () => {
    expect(showsSourceStepNote(true, 'PLANNING', 'OTHER', 0)).toBe(true);
    expect(showsSourceStepNote(false, 'PLANNING', 'OTHER', 0)).toBe(false);
    expect(showsSourceStepNote(true, 'PLANNING', 'OTHER', 1)).toBe(false);
    expect(showsSourceStepNote(true, 'CONFIRMED', 'OTHER', 0)).toBe(false);
    // On HSH, suppliers are invited there: no supplier is needed here.
    expect(showsSourceStepNote(true, 'PLANNING', 'HSH', 0)).toBe(false);
    expect(en['tender.sourcing.to-confirm-suppliers']).toBe(
      '{{start}}To confirm:{{end}} no suppliers added.'
    );
  });

  it('links the Items gap to the Items tab with its gaps listed', () => {
    expect(gapLinkSearch('items')).toEqual({ tab: 'items', gaps: '1' });
  });
});

describe('OMS-REG-PRCM-SRC-04.5 once the Confirm window has listed the Source gap, the Source step is flagged', () => {
  it('lists the Source gap on opening, which flags the Source step with what is missing', () => {
    expect(listsSourceGap(['NO_INVITED_SUPPLIER'])).toBe(true);
    expect(sourceStepFlag(true, true)).toEqual({
      count: 1,
      note: 'tender.steps.no-suppliers',
    });
    expect(en['tender.steps.no-suppliers']).toBe('No suppliers invited');
  });

  it('sets no flag before the gap is listed, nor once a supplier is invited', () => {
    expect(sourceStepFlag(false, true)).toBeUndefined();
    expect(sourceStepFlag(true, false)).toBeUndefined();
    expect(listsSourceGap(['INCOTERM'])).toBe(false);
  });

  it('sets every page’s flag on opening, each counting its own gaps', () => {
    const gaps: ConfirmGap[] = [
      'INCOTERM',
      'CONTRACT_END_DATE',
      'NO_LINES',
      'NO_INVITED_SUPPLIER',
    ];
    const flags = openingStepFlags(gaps, []);
    expect(flags.plan?.count).toBe(2);
    expect(flags.items?.count).toBe(1);
    expect(listsSourceGap(gaps)).toBe(true);
  });

  it('leaves the Source step’s flag to the Source tab', () => {
    expect(
      openingStepFlags(['NO_INVITED_SUPPLIER'], COMPLETE)
    ).not.toHaveProperty('source');
  });

  it('keeps the gap listed until a supplier is invited', () => {
    // A read that finds a supplier where the last had none: invited.
    expect(sourceGapStillListed(true, 0, 1)).toBe(false);
    // The first read finds one: invited before the tab opened.
    expect(sourceGapStillListed(true, undefined, 1)).toBe(false);
    // Still none.
    expect(sourceGapStillListed(true, 0, 0)).toBe(true);
    expect(sourceGapStillListed(true, undefined, 0)).toBe(true);
    // A rejected confirm: the tab's stale read still holds the supplier the
    // window knows is gone, then the re-read drops it. Listed throughout, so
    // the note shows once the re-read lands.
    expect(sourceGapStillListed(true, 1, 1)).toBe(true);
    expect(sourceGapStillListed(true, 1, 0)).toBe(true);
    expect(sourceGapStillListed(false, 1, 0)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-04.6 with no gaps, the window summarises the tender', () => {
  const lines = [
    line('1', { productSpecifications: 'Blister packs', supplyConditions: '' }),
    line('2', { supplyConditions: 'Cold chain', packSize: null }),
    line('3', { productSpecifications: '  ', packSize: null }),
  ];
  const summary = confirmSummary(
    tender({
      documents: [
        {
          id: 'd1',
          versions: [
            { id: 'v1', fileName: 'spec-v1.pdf' },
            { id: 'v2', fileName: 'spec-v2.pdf' },
          ],
        },
      ],
    }),
    lines,
    [supplier('a', 'Acme Pharma'), supplier('b', 'Beta Medical')]
  );

  it('shows the description and a competitive tender’s method', () => {
    expect(summary.plan.description).toBe('Antibiotics 2027');
    expect(summary.plan.sourcing).toBe('tender.sourcing.summary-competitive');
    expect(en['tender.sourcing.summary-competitive']).toBe(
      'Competitive · {{method}}'
    );
  });

  it('shows direct contracting, which has no method', () => {
    expect(
      confirmSummary(
        tender({ sourcingType: 'DIRECT_CONTRACTING', method: null }),
        lines,
        []
      ).plan.sourcing
    ).toBe('label.direct-contracting');
  });

  it('lists the plan’s facts in order: Our reference, Incoterm, Advertised from, Bids or Quotes close, Term', () => {
    const facts = summary.plan.facts;
    expect(facts.map(fact => fact.label)).toEqual([
      'label.our-reference',
      'tender.plan.incoterm',
      'tender.sourcing.dates-advertised-from',
      'tender.sourcing.dates-quotes-close',
      'label.term',
    ]);
    expect(en['tender.sourcing.dates-advertised-from']).toBe('Advertised from');
    expect(en['tender.sourcing.dates-quotes-close_bid']).toBe('Bids close');
    expect(facts[0]?.value).toBe('MOH/2027/04');
    // The Incoterm by its code, as the prototype shows it.
    expect(facts[1]?.value).toBe('CIF');
    // The dates are shown, not left empty.
    expect(facts[2]?.value).not.toBe('—');
    expect(facts[3]?.value).not.toBe('—');
    expect(facts[4]?.value).toBe('label.one-off-purchase');
    expect(facts.map(fact => fact.testId)).toEqual([
      'tender-confirm-reference',
      'tender-confirm-incoterm',
      'tender-confirm-advertised-from',
      'tender-confirm-closes',
      'tender-confirm-term',
    ]);
  });

  it('lists Category after Our reference only where the deployment shows it', () => {
    const shown = confirmSummary(tender(), lines, [], 'Pharmaceuticals');
    expect(shown.plan.facts[1]).toEqual({
      label: 'label.category',
      value: 'Pharmaceuticals',
      testId: 'tender-confirm-category',
    });
    expect(confirmSummary(tender(), lines, [], '').plan.facts[1]?.value).toBe(
      '—'
    );
  });

  it('shows a dash for a fact not filled in, the term included', () => {
    const empty = confirmSummary(
      tender({
        reference: null,
        incoterm: null,
        plannedAdvertisementDatetime: null,
        responseDeadlineDatetime: null,
        term: null,
      }),
      lines,
      []
    );
    expect(empty.plan.facts.map(fact => fact.value)).toEqual([
      '—',
      '—',
      '—',
      '—',
      '—',
    ]);
  });

  it('reads No term for a tender with No term', () => {
    const noTerm = confirmSummary(tender({ term: 'NO_TERM' }), lines, []);
    expect(
      noTerm.plan.facts.find(fact => fact.testId === 'tender-confirm-term')
        ?.value
    ).toBe('tender.plan.term-none');
  });

  it('counts the items with specifications, with supply conditions and asking for a total in any pack size', () => {
    expect(summary.items.total).toBe(3);
    expect(
      summary.items.counts.map(count => [count.label, count.testId])
    ).toEqual([
      [
        'tender.sourcing.summary-with-specifications',
        'tender-confirm-with-specifications',
      ],
      [
        'tender.sourcing.summary-with-supply-conditions',
        'tender-confirm-with-supply-conditions',
      ],
      ['tender.sourcing.summary-total-only', 'tender-confirm-total-only'],
    ]);
    // Each "n of total": t() returns the key under vitest.
    expect(
      summary.items.counts.every(c => c.value === 'tender.n-of-total')
    ).toBe(true);
  });

  it('names the invited suppliers by code and name, and the documents for suppliers by their latest file', () => {
    expect(summary.suppliers).toEqual([
      { code: 'S-a', name: 'Acme Pharma' },
      { code: 'S-b', name: 'Beta Medical' },
    ]);
    expect(summary.plan.documents).toEqual(['spec-v2.pdf']);
    expect(confirmSummary(tender(), lines, []).plan.documents).toEqual([]);
  });
});

describe('OMS-REG-PRCM-SRC-04.7 Confirm is disabled while any gap remains', () => {
  it('is disabled with a gap, and enabled with none', () => {
    expect(canPressConfirm(['NO_INVITED_SUPPLIER'], can, false)).toBe(false);
    expect(canPressConfirm(['INCOMPLETE_LINES'], can, false)).toBe(false);
    expect(canPressConfirm([], can, false)).toBe(true);
  });

  it('is disabled while a confirm is under way', () => {
    expect(canPressConfirm([], can, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-04.8 a user without the “confirm tenders” ability is told why, and Confirm is disabled', () => {
  it('says only a procurement approver can confirm', () => {
    expect(cannotConfirmMessage(noAbility)).toBe(
      'tender.sourcing.cannot-confirm-ability'
    );
    expect(en['tender.sourcing.cannot-confirm-ability']).toBe(
      'Only a procurement approver can confirm a tender.'
    );
    expect(canPressConfirm([], noAbility, false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-04.9 with “confirm own tender” off, the creator is told why they can’t confirm', () => {
  it('says someone else must confirm it', () => {
    expect(cannotConfirmMessage(ownTender)).toBe(
      'tender.sourcing.cannot-confirm-own'
    );
    expect(en['tender.sourcing.cannot-confirm-own']).toBe(
      'You created this tender. In this store, someone else must confirm it.'
    );
    expect(canPressConfirm([], ownTender, false)).toBe(false);
  });

  it('says nothing to a user who can confirm', () => {
    expect(cannotConfirmMessage(can)).toBeUndefined();
    expect(cannotConfirmMessage(undefined)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-SRC-04.1 confirming with no invited supplier is rejected', () => {
  it('lists the Source gap and keeps Confirm disabled', () => {
    expect(
      confirmGapLines(['NO_INVITED_SUPPLIER'], COMPLETE).map(gap => gap.step)
    ).toEqual(['source']);
    expect(canPressConfirm(['NO_INVITED_SUPPLIER'], can, false)).toBe(false);
  });

  it('shows the server’s rejection in the window', () => {
    expect(
      moveOutcome({
        __typename: 'ConfirmTenderError',
        error: { description: 'Fix these before confirming' },
      })
    ).toEqual({ kind: 'rejected', message: 'Fix these before confirming' });
  });
});

describe('OMS-REG-PRCM-SRC-04.2 confirming succeeds once a supplier is invited and no other page holds a gap', () => {
  it('enables Confirm, and the tender moves to Confirmed', () => {
    expect(confirmGapLines([], COMPLETE)).toEqual([]);
    expect(canPressConfirm([], can, false)).toBe(true);
    expect(
      moveOutcome({ __typename: 'TenderNode', status: 'CONFIRMED' })
    ).toEqual({ kind: 'moved', status: 'CONFIRMED' });
  });
});

describe('OMS-REG-PRCM-PLN-02.18 following the Plan gap opens the Plan tab with its note and the cursor in the first missing field', () => {
  it('links to the Plan tab with its gaps listed', () => {
    expect(gapLinkSearch('plan')).toEqual({ tab: 'plan', gaps: '1' });
  });

  it('sets the Plan step’s flag, which the tab takes as its gaps being listed', () => {
    const flags = openingStepFlags(['INCOTERM', 'NO_INVITED_SUPPLIER'], []);
    expect(flags.plan).toEqual({
      count: 1,
      note: 'tender.steps.missing-fields',
    });
    expect(firstGapField(['INCOTERM'])).toBe('incoterm');
  });

  it('counts only the plan’s own gaps on the Plan step', () => {
    expect(
      planStepFlag(true, ['INCOTERM', 'NO_LINES', 'NO_INVITED_SUPPLIER'])?.count
    ).toBe(1);
    expect(
      planStepFlag(true, ['NO_LINES', 'NO_INVITED_SUPPLIER'])
    ).toBeUndefined();
    expect(pressNextItems(false, ['NO_LINES'])).toEqual({
      open: true,
      listed: false,
    });
  });
});

describe('OMS-REG-PRCM-PLN-02.2 confirming is rejected while the Incoterm is empty', () => {
  it('names the Incoterm in the Plan gap and keeps Confirm disabled', () => {
    expect(planFields(['INCOTERM'])).toBe('tender.plan.incoterm');
    expect(canPressConfirm(['INCOTERM'], can, false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-02.3 confirming is rejected while the description, advertisement date or response deadline is empty', () => {
  it('names each, in field order', () => {
    expect(
      planFields(['RESPONSE_DEADLINE', 'DESCRIPTION', 'ADVERTISEMENT_DATE'])
    ).toBe(
      'label.description, tender.plan.advertise-date, and tender.plan.quote-deadline'
    );
    expect(canPressConfirm(['DESCRIPTION'], can, false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-02.28 a tender with No term can be confirmed', () => {
  it('lists no Plan gap for the term, so Confirm can be pressed', () => {
    expect(planFields([])).toBeUndefined();
    expect(canPressConfirm([], can, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-PLN-02.29 confirming is rejected while no term is chosen', () => {
  it('names the term', () => {
    expect(planFields(['TERM'])).toBe('label.term');
    expect(canPressConfirm(['TERM'], can, false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-02.5 confirming is rejected while the response deadline is earlier than the advertisement date', () => {
  it('says the quote deadline is before the advertisement date', () => {
    expect(
      confirmGapLines(['RESPONSE_DEADLINE_BEFORE_ADVERTISEMENT'], COMPLETE)
    ).toEqual([{ step: 'plan', key: 'tender.sourcing.gap-plan-deadline' }]);
    expect(en['tender.sourcing.gap-plan-deadline']).toBe(
      'Plan: Quote deadline is before the advertisement date'
    );
  });
});

describe('OMS-REG-PRCM-PLN-02.6 confirming succeeds once every required field is filled and the deadline is not before the advertisement date', () => {
  it('lists no Plan gap and enables Confirm', () => {
    expect(confirmGapLines([], COMPLETE)).toEqual([]);
    expect(canPressConfirm([], can, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-PLN-02.7 confirming is rejected while the term is contract period with no length, or contract end date with no date', () => {
  it('names the missing length or date', () => {
    expect(planFields(['CONTRACT_PERIOD_LENGTH'])).toBe(
      'tender.plan.term-contract-period'
    );
    expect(planFields(['CONTRACT_END_DATE'])).toBe(
      'tender.plan.term-contract-end-date'
    );
  });
});

describe('OMS-REG-PRCM-PLN-02.20 confirming a competitive tender is rejected while it has no method', () => {
  it('names the method', () => {
    expect(planFields(['METHOD'])).toBe('label.method');
    expect(canPressConfirm(['METHOD'], can, false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-03.4 confirming is rejected while a field required to confirm is empty', () => {
  it('lists the field and keeps Confirm disabled', () => {
    expect(planFields(['DESCRIPTION', 'INCOTERM'])).toBe(
      'label.description and tender.plan.incoterm'
    );
    expect(canPressConfirm(['DESCRIPTION', 'INCOTERM'], can, false)).toBe(
      false
    );
  });
});

describe('OMS-REG-PRCM-03.5 confirming succeeds once every field required to confirm is filled', () => {
  it('enables Confirm with nothing listed', () => {
    expect(planFields([])).toBeUndefined();
    expect(canPressConfirm([], can, false)).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-04.15 Confirm tender appears only once a route is chosen; the server refuses confirming a tender with no route', () => {
  it('offers no Confirm tender, so the window lists no route gap', () => {
    expect(confirmPlacement(null)).toBe('none');
    expect(listsSourceGap(['NO_ADVERTISING_ROUTE'])).toBe(false);
    expect(confirmGapLines(['NO_ADVERTISING_ROUTE'], COMPLETE)).toEqual([]);
  });

  it('holds no Source gap of its own until a route is chosen, nor on HSH', () => {
    expect(hasSourceGap('PLANNING', null, 0)).toBe(false);
    expect(hasSourceGap('PLANNING', 'HSH', 0)).toBe(false);
    expect(hasSourceGap('PLANNING', 'OTHER', 0)).toBe(true);
  });
});

describe('OMS-REG-PRCM-SRC-04.6 each step’s Review link opens its page', () => {
  it('Plan and Items open their tab to read; Source arrives with its gaps listed', () => {
    expect(reviewLinkSearch('plan')).toEqual({ tab: 'plan' });
    expect(reviewLinkSearch('items')).toEqual({ tab: 'items' });
    expect(reviewLinkSearch('source')).toEqual({ tab: 'source', gaps: '1' });
    expect(en['tender.sourcing.review-plan']).toBe('Review Plan');
    expect(en['tender.sourcing.review-items']).toBe('Review Items');
  });

  it('titles the window Review and confirm tender', () => {
    expect(en['tender.sourcing.review-and-confirm-title']).toBe(
      'Review and confirm tender'
    );
  });
});

describe('OMS-REG-PRCM-SRC-04.16 the summary’s Source section names the route', () => {
  it('sent yourself: how many suppliers, with Review suppliers', () => {
    expect(
      routeSummary({
        route: 'OTHER',
        suppliers: [
          { code: 'A', name: 'Acme' },
          { code: 'B', name: 'Beta' },
        ],
      })
    ).toBe('tender.sourcing.summary-sent-yourself');
    expect(en['tender.sourcing.summary-sent-yourself_other']).toBe(
      'Sent yourself to {{count}} suppliers'
    );
    expect(reviewSourceLink('OTHER', false)).toBe(
      'tender.sourcing.review-suppliers'
    );
  });

  it('on HSH: Health Supply Hub, with Review Source for an approver only', () => {
    expect(routeSummary({ route: 'HSH', suppliers: [] })).toBe(
      'heading.health-supply-hub'
    );
    expect(en['tender.sourcing.summary-hsh']).toBe(
      'After confirming, upload it to Health Supply Hub and invite suppliers there.'
    );
    expect(reviewSourceLink('HSH', true)).toBe('tender.sourcing.review-source');
    expect(reviewSourceLink('HSH', false)).toBeUndefined();
  });

  it('reads the route from the tender', () => {
    expect(
      confirmSummary(tender({ advertisingRoute: 'HSH' }), COMPLETE, []).route
    ).toBe('HSH');
    expect(confirmSummary(tender(), COMPLETE, []).route).toBe('OTHER');
  });
});
