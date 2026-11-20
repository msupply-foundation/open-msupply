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
  reviewSourceLink,
  routeSummary,
  sourceGapStillListed,
  sourceStepFlag,
  sourceStepNote,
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
  description: 'Antibiotics 2027',
  sourcingType: 'COMPETITIVE',
  advertisingRoute: 'OTHER',
  method: 'RFQ',
  incoterm: 'CIF',
  responseDeadlineDatetime: '2027-03-01T10:00:00Z',
  confirmGaps: [],
  documents: [],
  ...extra,
});

const supplier = (id: string, name: string): ConfirmSupplier => ({
  id,
  supplier: { id: `name-${id}`, name },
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
    expect(en['tender.sourcing.gap-source']).toBe(
      'Source: no suppliers invited'
    );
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
    expect(sourceStepNote(true, 'PLANNING', 'OTHER', 0)).toBe(
      'tender.sourcing.step-note'
    );
    expect(sourceStepNote(false, 'PLANNING', 'OTHER', 0)).toBeUndefined();
    expect(sourceStepNote(true, 'PLANNING', 'OTHER', 1)).toBeUndefined();
    expect(sourceStepNote(true, 'CONFIRMED', 'OTHER', 0)).toBeUndefined();
    // On HSH, suppliers are invited there: no supplier is needed here.
    expect(sourceStepNote(true, 'PLANNING', 'HSH', 0)).toBeUndefined();
    expect(en['tender.sourcing.step-note']).toBe(
      'To confirm this tender: invite at least one supplier.'
    );
  });

  it('links the Items gap to the Items tab with its gaps listed', () => {
    expect(gapLinkSearch('items')).toEqual({ tab: 'items', gaps: '1' });
  });
});

describe('OMS-REG-PRCM-SRC-04.5 once the Confirm window has listed the Source gap, the Source step shows 1 to fix', () => {
  it('lists the Source gap on opening, which sets the Source step’s flag to 1 to fix', () => {
    expect(listsSourceGap(['NO_INVITED_SUPPLIER'])).toBe(true);
    expect(sourceStepFlag(true, true)).toEqual({
      count: 1,
      note: 'tender.plan.step-to-fix',
    });
    expect(en['tender.plan.step-to-fix']).toBe('{{count}} to fix');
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

  it('shows the description, a competitive tender’s method, the Incoterm and deadline', () => {
    expect(summary.description).toBe('Antibiotics 2027');
    expect(summary.sourcing).toBe('tender.sourcing.summary-competitive');
    expect(en['tender.sourcing.summary-competitive']).toBe(
      'Competitive · {{method}}'
    );
    expect(summary.incoterm).toBe('tender.plan.incoterm-cif');
    expect(summary.closes).toBe('2027-03-01T10:00:00Z');
  });

  it('shows direct contracting, which has no method', () => {
    expect(
      confirmSummary(
        tender({ sourcingType: 'DIRECT_CONTRACTING', method: null }),
        lines,
        []
      ).sourcing
    ).toBe('label.direct-contracting');
  });

  it('counts the items with specifications, with supply conditions and asking for a total in any pack size', () => {
    expect(summary.items).toEqual({
      total: 3,
      withSpecifications: 1,
      withSupplyConditions: 1,
      totalOnly: 2,
    });
  });

  it('names the invited suppliers and the documents for suppliers by their latest file', () => {
    expect(summary.suppliers).toEqual(['Acme Pharma', 'Beta Medical']);
    expect(summary.documents).toEqual(['spec-v2.pdf']);
    expect(confirmSummary(tender(), lines, []).documents).toEqual([]);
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
    expect(flags.plan).toEqual({ count: 1, note: 'tender.plan.step-to-fix' });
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

describe('OMS-REG-PRCM-SRC-04.15 confirming with no route chosen is rejected, and the window says to choose how to send it', () => {
  it('lists "Source: choose how to send it", linking to Source', () => {
    expect(
      confirmGapLines(['NO_ADVERTISING_ROUTE'], COMPLETE).map(gap => [
        gap.step,
        gap.key,
      ])
    ).toEqual([['source', 'tender.sourcing.gap-source-route']]);
    expect(en['tender.sourcing.gap-source-route']).toBe(
      'Source: choose how to send it'
    );
    expect(listsSourceGap(['NO_ADVERTISING_ROUTE'])).toBe(true);
  });

  it('keeps the Source step flagged, with its note, until a route is chosen', () => {
    expect(hasSourceGap('PLANNING', null, 0)).toBe(true);
    expect(sourceStepNote(true, 'PLANNING', null, 0)).toBe(
      'tender.sourcing.step-note-route'
    );
    expect(hasSourceGap('PLANNING', 'HSH', 0)).toBe(false);
  });
});

describe('OMS-REG-PRCM-SRC-04.16 the summary’s Source section names the route', () => {
  it('sent yourself: how many suppliers, with Review suppliers', () => {
    expect(routeSummary({ route: 'OTHER', suppliers: ['Acme', 'Beta'] })).toBe(
      'tender.sourcing.summary-sent-yourself'
    );
    expect(en['tender.sourcing.summary-sent-yourself_other']).toBe(
      'Sent yourself to {{count}} suppliers'
    );
    expect(reviewSourceLink('OTHER', false)).toBe(
      'tender.sourcing.review-suppliers'
    );
  });

  it('on HSH: what happens after confirming, with Review Source for an approver only', () => {
    expect(routeSummary({ route: 'HSH', suppliers: [] })).toBe(
      'tender.sourcing.summary-hsh'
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
