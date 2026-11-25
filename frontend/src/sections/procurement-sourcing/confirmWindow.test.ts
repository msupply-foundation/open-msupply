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
  confirmReview,
  gapCount,
  sourceReviewLink,
  sourceReviewTitle,
  gapLinkSearch,
  listsSourceGap,
  openingStepFlags,
  sourceGap,
  sourceGapStillListed,
  sourceStepNote,
  sourceStepFlag,
  type ConfirmPermission,
  type ConfirmSupplier,
  type ConfirmTender,
  type GapLine,
} from './confirmWindow';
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
  advertisingRoute: 'OTHER',
  reference: 'REF-7',
  description: 'Antibiotics 2027',
  sourcingType: 'COMPETITIVE',
  method: 'RFQ',
  incoterm: 'CIF',
  customFields: null,
  plannedAdvertisementDatetime: '2027-02-01T10:00:00Z',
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
  supplier: { id: `name-${id}`, code: id.toUpperCase(), name },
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

/** The Plan's named fields, one line each, as the window lists them. */
const planFields = (gaps: ConfirmGap[]): string | undefined =>
  confirmGapLines(gaps, COMPLETE)
    .filter((gap: GapLine) => gap.key === 'tender.sourcing.gap-plan-missing')
    .map(gap => gap.vars?.fields)
    .join(', ') || undefined;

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
      ['items', 'tender.sourcing.gap-items-none'],
      ['source', 'tender.sourcing.gap-source'],
    ]);
  });

  it('lists each missing Plan field on its own line, so the count matches the step’s', () => {
    const lines = confirmGapLines(['DESCRIPTION', 'INCOTERM'], COMPLETE);
    expect(lines.map(gap => gap.vars?.fields)).toEqual([
      'label.description',
      'tender.plan.incoterm',
    ]);
    expect(gapCount(lines, 'plan')).toBe(2);
    expect(gapCount(lines, 'items')).toBe(0);
  });

  it('starts each line with its page’s name, then a capital, as the tenders prototype does', () => {
    expect(en['tender.sourcing.gap-plan-missing']).toBe(
      'Plan: {{fields}} not filled in'
    );
    expect(en['tender.sourcing.gap-plan-deadline']).toMatch(/^Plan: /);
    expect(en['tender.sourcing.gap-items']).toBe('Items: {{gap}}');
    expect(en['tender.sourcing.gap-items-none']).toBe('Items: No items added');
    expect(en['tender.sourcing.gap-source']).toBe('Source: No suppliers added');
    expect(en['tender.sourcing.gap-source-route']).toBe(
      'Source: Choose how to send it to suppliers'
    );
  });

  it('heads the list with how many there are to fix', () => {
    expect(en['tender.sourcing.gaps-heading_one']).toBe(
      'Fix this before confirming:'
    );
    expect(en['tender.sourcing.gaps-heading_other']).toBe(
      'Fix these {{count}} things before confirming:'
    );
  });

  it('words the Items gaps as the Items tab does, with a capital', () => {
    expect(confirmGapLines(['NO_LINES'], [])).toEqual([
      { step: 'items', key: 'tender.sourcing.gap-items-none' },
    ]);
    const incomplete = [
      line('1', { isIncomplete: true, totalQuantity: null }),
      line('2', { isIncomplete: true, totalQuantity: null }),
      line('3'),
    ];
    expect(confirmGapLines(['INCOMPLETE_LINES'], incomplete)).toEqual([
      {
        step: 'items',
        key: 'tender.sourcing.gap-items',
        // The Items tab's words with a capital (t() returns the key here).
        vars: { gap: 'Tender.items.gap-missing-quantity' },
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

  it('shows the step note on arrival while no supplier is invited, sending it yourself', () => {
    expect(sourceStepNote(true, sourceGap('PLANNING', 'OTHER', 0))).toBe(
      'tender.sourcing.step-note'
    );
    expect(
      sourceStepNote(false, sourceGap('PLANNING', 'OTHER', 0))
    ).toBeUndefined();
    expect(sourceGap('PLANNING', 'OTHER', 1)).toBeUndefined();
    expect(sourceGap('CONFIRMED', 'OTHER', 0)).toBeUndefined();
    expect(en['tender.sourcing.step-note']).toBe(
      'To confirm: no suppliers added.'
    );
  });

  it('needs no supplier on Health Supply Hub, where suppliers are invited there', () => {
    expect(sourceGap('PLANNING', 'HSH', 0)).toBeUndefined();
  });

  it('links the Items gap to the Items tab with its gaps listed', () => {
    expect(gapLinkSearch('items')).toEqual({ tab: 'items', gaps: '1' });
  });
});

describe('OMS-REG-PRCM-SRC-01.15 confirming a tender with no route is rejected, naming the Source step', () => {
  it('lists the missing route as a Source gap, and says to choose how to send it', () => {
    expect(
      confirmGapLines(['NO_ADVERTISING_ROUTE'], []).map(row => [
        row.step,
        row.key,
      ])
    ).toEqual([['source', 'tender.sourcing.gap-source-route']]);
    expect(listsSourceGap(['NO_ADVERTISING_ROUTE'])).toBe(true);
    expect(sourceGap('PLANNING', null, 0)).toBe('route');
    expect(sourceStepNote(true, 'route')).toBe(
      'tender.sourcing.step-note-route'
    );
    expect(en['tender.sourcing.step-note-route']).toBe(
      'To confirm: choose how to send it to suppliers.'
    );
  });
});

describe('OMS-REG-PRCM-SRC-04.5 once the Confirm window has listed the Source gap, the Source step is flagged', () => {
  it('lists the Source gap on opening, which flags the Source step with what is missing', () => {
    expect(listsSourceGap(['NO_INVITED_SUPPLIER'])).toBe(true);
    expect(sourceStepFlag(true, 'supplier')).toEqual({
      count: 1,
      note: 'tender.steps.no-suppliers',
    });
    expect(en['tender.steps.no-suppliers']).toBe('No suppliers invited');
  });

  it('says to choose how to send it while no route is chosen', () => {
    expect(listsSourceGap(['NO_ADVERTISING_ROUTE'])).toBe(true);
    expect(sourceStepFlag(true, 'route')).toEqual({
      count: 1,
      note: 'tender.steps.no-route',
    });
    expect(en['tender.steps.no-route']).toBe(
      'Choose how to send it to suppliers'
    );
  });

  it('sets no flag before the gap is listed, nor once a supplier is invited', () => {
    expect(sourceStepFlag(false, 'supplier')).toBeUndefined();
    expect(sourceStepFlag(true, undefined)).toBeUndefined();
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

describe('OMS-REG-PRCM-SRC-04.6 the window shows what is being confirmed, step by step, whether or not anything is missing', () => {
  const lines = [
    line('1', { productSpecifications: 'Blister packs', supplyConditions: '' }),
    line('2', { supplyConditions: 'Cold chain', packSize: null }),
    line('3', { productSpecifications: '  ', packSize: null }),
  ];
  const review = confirmReview(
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
    [supplier('a', 'Acme Pharma'), supplier('b', 'Beta Medical')],
    'Medicines'
  );
  const fact = (testId: string) =>
    review.plan.facts.find(row => row.testId === testId)?.value;

  it('shows Plan’s description, a competitive tender’s method and its details', () => {
    expect(review.plan.description).toBe('Antibiotics 2027');
    expect(review.plan.sourcing).toBe('tender.sourcing.summary-competitive');
    expect(en['tender.sourcing.summary-competitive']).toBe(
      'Competitive · {{method}}'
    );
    expect(review.plan.facts.map(row => row.label)).toEqual([
      'label.our-reference',
      'label.category',
      'tender.plan.incoterm',
      'tender.sourcing.upload-advertised-from',
      'tender.sourcing.quotes-close',
      'label.term',
    ]);
    expect(fact('tender-confirm-reference')).toBe('REF-7');
    expect(fact('tender-confirm-category')).toBe('Medicines');
    expect(fact('tender-confirm-incoterm')).toBe('CIF');
    expect(fact('tender-confirm-term')).toBe('label.one-off-purchase');
  });

  it('shows a dash for a detail not filled in, and leaves out a category the deployment hides', () => {
    const bare = confirmReview(
      tender({
        reference: null,
        incoterm: null,
        plannedAdvertisementDatetime: null,
      }),
      lines,
      [],
      undefined
    );
    expect(bare.plan.facts.map(row => [row.testId, row.value])).toEqual([
      ['tender-confirm-reference', '—'],
      ['tender-confirm-incoterm', '—'],
      ['tender-confirm-advertised-from', '—'],
      ['tender-confirm-closes', expect.any(String)],
      ['tender-confirm-term', 'label.one-off-purchase'],
    ]);
  });

  it('shows direct contracting, which has no method', () => {
    expect(
      confirmReview(
        tender({ sourcingType: 'DIRECT_CONTRACTING', method: null }),
        lines,
        [],
        undefined
      ).plan.sourcing
    ).toBe('label.direct-contracting');
  });

  it('counts the items with specifications, with supply conditions and asking for a total quantity only', () => {
    expect(review.items.total).toBe(3);
    expect(review.items.counts.map(row => [row.testId, row.value])).toEqual([
      ['tender-confirm-with-specifications', 'tender.n-of-total'],
      ['tender-confirm-with-supply-conditions', 'tender.n-of-total'],
      ['tender-confirm-total-only', 'tender.n-of-total'],
    ]);
    expect(en['tender.sourcing.summary-total-only']).toBe(
      'Total quantity only, any pack size'
    );
  });

  it('names the invited suppliers by code and name, and the documents for suppliers by their latest file', () => {
    expect(review.source).toEqual({
      route: 'OTHER',
      suppliers: [
        { code: 'A', name: 'Acme Pharma' },
        { code: 'B', name: 'Beta Medical' },
      ],
    });
    expect(sourceReviewTitle(review.source)).toBe(
      'tender.sourcing.review-sent-yourself'
    );
    expect(review.plan.documents).toEqual(['spec-v2.pdf']);
    expect(
      confirmReview(tender(), lines, [], undefined).plan.documents
    ).toEqual([]);
  });

  it('heads Source with the route, or Suppliers while none is chosen', () => {
    expect(sourceReviewTitle({ route: 'HSH', suppliers: [] })).toBe(
      'heading.health-supply-hub'
    );
    expect(sourceReviewTitle({ route: null, suppliers: [] })).toBe(
      'tender.sourcing.suppliers'
    );
  });

  it('links Source back to its suppliers, or its page; on Health Supply Hub only for whoever can change the route', () => {
    const sent = {
      route: 'OTHER' as const,
      suppliers: [{ code: 'A', name: 'A' }],
    };
    expect(sourceReviewLink(sent, false)).toBe(
      'tender.sourcing.review-suppliers'
    );
    expect(sourceReviewLink({ route: null, suppliers: [] }, false)).toBe(
      'tender.sourcing.review-source'
    );
    expect(sourceReviewLink({ route: 'HSH', suppliers: [] }, true)).toBe(
      'tender.sourcing.review-source'
    );
    expect(
      sourceReviewLink({ route: 'HSH', suppliers: [] }, false)
    ).toBeUndefined();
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
      'label.description, tender.plan.advertise-date, tender.plan.quote-deadline'
    );
    expect(canPressConfirm(['DESCRIPTION'], can, false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-PLN-02.21 a tender with no term can be confirmed', () => {
  it('lists no Plan gap for the term, so Confirm can be pressed', () => {
    expect(planFields([])).toBeUndefined();
    expect(canPressConfirm([], can, false)).toBe(true);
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
      'label.description, tender.plan.incoterm'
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
