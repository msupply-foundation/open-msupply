import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import { localisedDateTime } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  appendCommonComment,
  commentChange,
  commentRows,
  lineBreakCount,
  commonComments,
  decisionBadgeText,
  decisionBadgeTone,
  decisionHint,
  decisionOptions,
  decisionOptionText,
  decisionSelectOptions,
  decisionSelectValue,
  decisionWidthRem,
  evaluationMode,
  evaluationOpensNotice,
  inShownOrder,
  isLit,
  movesTenderOn,
  msUntilEvaluationOpens,
  noteChange,
  noteHoverText,
  offersPreferred,
  pressDecision,
  rejectionText,
  selectDecision,
  verdictOptions,
  type DecisionOption,
} from './judging';
import { decisionText, type LineQuote, type PageLine } from './linePage';
import type { TenderStatus } from './evaluateList';

// Judging quotes on the line page (spec/procurement/evaluation EV2), from the
// behaviours' briefs: case EVL-04 (judging quotes), EVL-08.12 (the decision in
// words), and the core's 02.8 (the first outcome moves the tender on). The
// server applies the rules it owns and has its own tests (C1's wp14); these
// check what the page asks it for and shows of the answer.

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

const TENDER = 't1';
const NOW = new Date('2026-11-12T10:00:00Z');
const PAST = '2026-11-11T17:00:00Z';
const FUTURE = '2026-11-14T17:00:00Z';

/** "Quotes close at <deadline> (in n days). You can evaluate them after
 *  that.": how many days depends on the time zone the test runs in. */
const closesAt = (deadline: string) =>
  new RegExp(
    `^Quotes close at ${localisedDateTime(deadline).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(in \\d days\\)\\. You can evaluate them after that\\.$`
  );

const quote = (over: Partial<LineQuote> = {}): LineQuote => ({
  id: 'q1',
  tenderLineId: 'l1',
  tenderSupplierId: 'ts1',
  supplierName: 'Aspen Pharmacare',
  supplierReference: 'ASP-7',
  evaluationOutcome: 'NOT_EVALUATED',
  isPreferred: false,
  rank: null,
  isLowest: false,
  evaluatorComment: null,
  offeredNumberOfPacks: 50,
  offeredPackSize: 10,
  offeredQuantity: 500,
  pricePerPack: 10,
  currencyCode: 'EUR',
  rate: 1.1,
  pricePerPackInStoreCurrency: 11,
  unitCost: 1.1,
  priceAdjustmentPercent: 0,
  adjustedUnitCost: 1.1,
  totalInQuoteCurrency: 500,
  totalInStoreCurrency: 550,
  shelfLife: '24 months',
  manufacturer: 'Aspen',
  manufacturerName: 'Aspen',
  deliveryTime: '10 weeks',
  deliveryMethod: 'SEA',
  supplierComment: null,
  documentsCount: 0,
  supplierDocumentsCount: 0,
  shelfLifeMonths: null,
  ...over,
});

const acceptable = (over: Partial<LineQuote> = {}) =>
  quote({ evaluationOutcome: 'ACCEPTABLE', ...over });
const preferred = (over: Partial<LineQuote> = {}) =>
  acceptable({ isPreferred: true, ...over });
const disqualified = (over: Partial<LineQuote> = {}) =>
  quote({ evaluationOutcome: 'DISQUALIFIED', ...over });

const line = (over: Partial<PageLine> = {}): PageLine => ({
  id: 'l1',
  lineNumber: 3,
  item: { id: 'i1', code: 'AMO250', name: 'Amoxicillin 250mg' },
  itemName: null,
  unitName: 'Tablet',
  productSpecifications: null,
  packSize: 10,
  numberOfPacks: 50,
  totalQuantity: 500,
  supplyConditions: null,
  internalComment: null,
  evaluationNote: null,
  isRankedByHand: false,
  requiredShelfLifeMonths: null,
  quoteCount: 1,
  quotes: [quote()],
  ...over,
});

describe('OMS-REG-PRCM-EVL-04.1 marking a quote acceptable', () => {
  it('asks for the acceptable outcome in one press', () => {
    expect(pressDecision(TENDER, quote(), 'ACCEPTABLE')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      evaluationOutcome: 'ACCEPTABLE',
    });
  });
  it('shows the saved quote with Acceptable lit and only it', () => {
    const saved = acceptable();
    expect(isLit(saved, 'ACCEPTABLE')).toBe(true);
    expect(isLit(saved, 'DISQUALIFIED')).toBe(false);
    expect(isLit(saved, 'PREFERRED')).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-04.2 marking a quote disqualified', () => {
  it('asks for the disqualified outcome in one press, from any outcome', () => {
    expect(pressDecision(TENDER, quote(), 'DISQUALIFIED')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      evaluationOutcome: 'DISQUALIFIED',
    });
    expect(
      pressDecision(TENDER, acceptable(), 'DISQUALIFIED').evaluationOutcome
    ).toBe('DISQUALIFIED');
  });
  it('shows the saved quote with Disqualified lit', () => {
    expect(isLit(disqualified(), 'DISQUALIFIED')).toBe(true);
    expect(isLit(disqualified(), 'ACCEPTABLE')).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-04.3 setting a quote back to not evaluated', () => {
  it('pressing the lit Acceptable or Disqualified again clears it', () => {
    expect(
      pressDecision(TENDER, acceptable(), 'ACCEPTABLE').evaluationOutcome
    ).toBe('NOT_EVALUATED');
    expect(
      pressDecision(TENDER, disqualified(), 'DISQUALIFIED').evaluationOutcome
    ).toBe('NOT_EVALUATED');
  });
  it('clearing the narrow screen’s pick sets it back too', () => {
    expect(selectDecision(TENDER, acceptable(), '')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      evaluationOutcome: 'NOT_EVALUATED',
    });
  });
});

describe('OMS-REG-PRCM-EVL-04.4 marking a quote that isn’t acceptable preferred', () => {
  it('asks for the preferred mark alone; the server marks it acceptable too', () => {
    const change = pressDecision(TENDER, quote(), 'PREFERRED');
    expect(change).toEqual({ tenderId: TENDER, id: 'q1', isPreferred: true });
    // No other outcome alongside it, which the server would reject.
    expect(change.evaluationOutcome).toBeUndefined();
    expect(pressDecision(TENDER, disqualified(), 'PREFERRED')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      isPreferred: true,
    });
  });
  it('shows a preferred quote with both Acceptable and the star lit', () => {
    expect(isLit(preferred(), 'ACCEPTABLE')).toBe(true);
    expect(isLit(preferred(), 'PREFERRED')).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-04.6 marking a quote preferred takes the mark from the other', () => {
  it('asks only for the new mark; the line the server returns shows one star', () => {
    expect(
      pressDecision(TENDER, acceptable({ id: 'q2' }), 'PREFERRED')
    ).toEqual({ tenderId: TENDER, id: 'q2', isPreferred: true });
    // The returned line: q2 preferred, q1 no longer.
    const returned = [acceptable(), preferred({ id: 'q2' })];
    expect(returned.filter(q => isLit(q, 'PREFERRED')).map(q => q.id)).toEqual([
      'q2',
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-04.7 the quote that lost its star stays acceptable', () => {
  it('shows Acceptable lit and the star out', () => {
    const lost = acceptable();
    expect(isLit(lost, 'ACCEPTABLE')).toBe(true);
    expect(isLit(lost, 'PREFERRED')).toBe(false);
    expect(decisionText(lost)).toBe('Acceptable');
  });
});

describe('OMS-REG-PRCM-EVL-04.8 removing a preferred mark leaves the quote acceptable', () => {
  it('pressing the lit star asks to clear the mark only, not the outcome', () => {
    expect(pressDecision(TENDER, preferred(), 'PREFERRED')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      isPreferred: false,
    });
  });
  it('picking Acceptable on the narrow screen does the same', () => {
    expect(selectDecision(TENDER, preferred(), 'ACCEPTABLE')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      isPreferred: false,
    });
  });
});

describe('OMS-REG-PRCM-EVL-04.9 disqualifying a preferred quote removes its mark', () => {
  it('asks for the disqualified outcome; the saved quote shows no star', () => {
    expect(pressDecision(TENDER, preferred(), 'DISQUALIFIED')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      evaluationOutcome: 'DISQUALIFIED',
    });
    expect(isLit(disqualified(), 'PREFERRED')).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-04.10 a preferred quote set back to not evaluated loses its mark', () => {
  it('pressing its lit Acceptable asks for not evaluated', () => {
    expect(
      pressDecision(TENDER, preferred(), 'ACCEPTABLE').evaluationOutcome
    ).toBe('NOT_EVALUATED');
    expect(isLit(quote(), 'PREFERRED')).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-04.11 setting quotes back never moves the tender back', () => {
  it('a change to not evaluated doesn’t re-read the tender for a new status', () => {
    const back = pressDecision(TENDER, acceptable(), 'ACCEPTABLE');
    expect(movesTenderOn('EVALUATION', back)).toBe(false);
    expect(movesTenderOn('RESPONSES_RECEIVED', back)).toBe(false);
  });
});

describe('OMS-REG-PRCM-02.8 the first outcome moves the tender to Evaluation', () => {
  it('a recorded outcome at Responses Received re-reads the tender', () => {
    for (const option of ['ACCEPTABLE', 'DISQUALIFIED', 'PREFERRED'] as const)
      expect(
        movesTenderOn(
          'RESPONSES_RECEIVED',
          pressDecision(TENDER, quote(), option)
        )
      ).toBe(true);
  });
  it('an outcome once in Evaluation, or a comment, doesn’t', () => {
    expect(
      movesTenderOn('EVALUATION', pressDecision(TENDER, quote(), 'ACCEPTABLE'))
    ).toBe(false);
    expect(
      movesTenderOn(
        'RESPONSES_RECEIVED',
        commentChange(TENDER, quote(), 'Follow up')!
      )
    ).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-04.12 judging before the response deadline is closed', () => {
  it('the decisions are not open at Responses Received before the deadline', () => {
    expect(evaluationMode('RESPONSES_RECEIVED', true, FUTURE, NOW)).toBe(
      'closed'
    );
  });
  it('a rejection for the deadline says when quotes close', () => {
    expect(
      rejectionText(
        {
          __typename: 'TenderResponseDeadlineNotPassed',
          description: 'x',
          responseDeadlineDatetime: FUTURE,
        },
        NOW
      )
    ).toMatch(closesAt(FUTURE));
  });
});

describe('OMS-REG-PRCM-EVL-04.13 judging once the response deadline has passed', () => {
  it('the decisions are open', () => {
    expect(evaluationMode('RESPONSES_RECEIVED', true, PAST, NOW)).toBe('edit');
  });
  it('they open at the deadline while the page is open', () => {
    expect(msUntilEvaluationOpens('RESPONSES_RECEIVED', FUTURE, NOW)).toBe(
      new Date(FUTURE).getTime() - NOW.getTime()
    );
    expect(
      msUntilEvaluationOpens('RESPONSES_RECEIVED', PAST, NOW)
    ).toBeUndefined();
    expect(msUntilEvaluationOpens('EVALUATION', FUTURE, NOW)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-04.14 before the deadline the line page says when evaluation opens', () => {
  it('shows the notice with the response deadline', () => {
    expect(evaluationOpensNotice('RESPONSES_RECEIVED', FUTURE, NOW)).toMatch(
      closesAt(FUTURE)
    );
  });
  it('shows none once it has passed, or past Responses Received', () => {
    expect(
      evaluationOpensNotice('RESPONSES_RECEIVED', PAST, NOW)
    ).toBeUndefined();
    expect(evaluationOpensNotice('EVALUATION', FUTURE, NOW)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-04.24 before the deadline the decisions are disabled', () => {
  it('shows them disabled (not as words) to a user who may judge', () => {
    expect(evaluationMode('RESPONSES_RECEIVED', true, FUTURE, NOW)).toBe(
      'closed'
    );
  });
  it('a user who may not judge reads the decision as words', () => {
    expect(evaluationMode('RESPONSES_RECEIVED', false, FUTURE, NOW)).toBe(
      'read'
    );
  });
});

describe('OMS-REG-PRCM-EVL-04.15 judging at Negotiation & Award', () => {
  it('stays open', () => {
    expect(evaluationMode('NEGOTIATION_AND_AWARD', true, PAST, NOW)).toBe(
      'edit'
    );
  });
  it('is read only once Finalised', () => {
    expect(evaluationMode('FINALISED', true, PAST, NOW)).toBe('read');
  });
  it('a rejection for a finalised tender says so', () => {
    expect(
      rejectionText({ __typename: 'TenderIsFinalised', description: 'x' })
    ).toBe('This tender is finalised and can no longer be changed.');
  });
});

describe('OMS-REG-PRCM-EVL-04.5 judging needs "create and edit tenders" only', () => {
  it('opens the decisions with that ability, whatever the quote ability', () => {
    // evaluationMode takes no "change suppliers' quotes" ability at all.
    expect(evaluationMode('EVALUATION', true, PAST, NOW)).toBe('edit');
    expect(evaluationMode('EVALUATION', false, PAST, NOW)).toBe('read');
  });
});

describe('OMS-REG-PRCM-EVL-04.23 judging asks for no reason', () => {
  it('each press sends the change alone: no reason, no confirmation', () => {
    const options: DecisionOption[] = [
      'DISQUALIFIED',
      'ACCEPTABLE',
      'PREFERRED',
    ];
    for (const option of options) {
      const change = pressDecision(TENDER, quote(), option);
      expect(Object.keys(change).sort()).toEqual(
        [
          'id',
          'tenderId',
          option === 'PREFERRED' ? 'isPreferred' : 'evaluationOutcome',
        ].sort()
      );
    }
  });
});

describe('OMS-REG-PRCM-EVL-04.21 an evaluator comment saved on a quote', () => {
  it('leaving a changed comment asks to save it', () => {
    expect(commentChange(TENDER, quote(), 'Short dated')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      evaluatorComment: { value: 'Short dated' },
    });
  });
  it('leaving it unchanged saves nothing; emptying it clears it', () => {
    expect(
      commentChange(TENDER, quote({ evaluatorComment: 'Fine' }), 'Fine ')
    ).toBeUndefined();
    expect(
      commentChange(TENDER, quote({ evaluatorComment: 'Fine' }), '  ')
    ).toEqual({
      tenderId: TENDER,
      id: 'q1',
      evaluatorComment: { value: null },
    });
  });
  it('grows as it is typed in, to eight lines; at rest shows four', () => {
    expect(commentRows(12, true)).toBe(8);
    expect(commentRows(12, false)).toBe(4);
    expect(commentRows(0, false)).toBe(1);
    expect(commentRows(2, true)).toBe(2);
    expect(lineBreakCount('a\nb\nc')).toBe(3);
    expect(lineBreakCount(null)).toBe(1);
  });
});

describe('OMS-REG-PRCM-EVL-04.22 a common comment is added to the end of the comment', () => {
  it('after "; " when there is a comment already', () => {
    expect(appendCommonComment('Good price', 'Shelf life too short')).toBe(
      'Good price; Shelf life too short'
    );
    expect(appendCommonComment('Good price  ', 'Lead time too long')).toBe(
      'Good price; Lead time too long'
    );
  });
  it('alone when there is none', () => {
    expect(appendCommonComment(null, 'Meets specification')).toBe(
      'Meets specification'
    );
    expect(appendCommonComment('  ', 'Meets specification')).toBe(
      'Meets specification'
    );
  });
  it('offers the fixed list, in the order ui-surface gives', () => {
    expect(commonComments()).toEqual([
      'Meets specification',
      'Pack size differs from requested',
      'Shelf life too short',
      'Not registered locally',
      'Incomplete quote: follow up with supplier',
      'Lead time too long',
      'Sample needed before decision',
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-04.17 an evaluation note saved on a tender line', () => {
  it('leaving a changed note asks to save it on the line', () => {
    expect(noteChange(TENDER, line(), 'Panel chose Aspen')).toEqual({
      tenderId: TENDER,
      id: 'l1',
      evaluationNote: { value: 'Panel chose Aspen' },
    });
  });
  it('leaving it unchanged saves nothing; emptying it clears it', () => {
    expect(
      noteChange(TENDER, line({ evaluationNote: 'Agreed' }), 'Agreed')
    ).toBeUndefined();
    expect(noteChange(TENDER, line({ evaluationNote: 'Agreed' }), '')).toEqual({
      tenderId: TENDER,
      id: 'l1',
      evaluationNote: { value: null },
    });
  });
});

// The log is written by the server (its tests cover what each entry holds).
// The page's part: each change it sends is the one detail the user changed,
// so the server's old-and-new diff is that detail, and leaving a field
// unchanged sends nothing to log.
describe('OMS-REG-PRCM-EVL-04.16 changing a line’s note logs the line’s evaluation change', () => {
  it('sends the note alone, and nothing when it didn’t change', () => {
    expect(Object.keys(noteChange(TENDER, line(), 'New')!).sort()).toEqual([
      'evaluationNote',
      'id',
      'tenderId',
    ]);
    expect(noteChange(TENDER, line({ evaluationNote: 'Same' }), 'Same')).toBe(
      undefined
    );
  });
});

describe('OMS-REG-PRCM-EVL-04.18 changing an outcome, preferred mark or comment logs "quote evaluated"', () => {
  it('each change names the quote and the detail changed', () => {
    expect(pressDecision(TENDER, quote(), 'ACCEPTABLE').id).toBe('q1');
    expect(pressDecision(TENDER, quote(), 'PREFERRED').isPreferred).toBe(true);
    expect(commentChange(TENDER, quote(), 'x')!.evaluatorComment).toEqual({
      value: 'x',
    });
  });
});

describe('OMS-REG-PRCM-EVL-04.25 a "quote evaluated" entry names the supplier and line', () => {
  it('the change is addressed by the quote, from which the server finds both', () => {
    const change = pressDecision(
      TENDER,
      quote({ id: 'q9', tenderLineId: 'l4' }),
      'DISQUALIFIED'
    );
    expect(change.id).toBe('q9');
    expect(change.tenderId).toBe(TENDER);
  });
});

describe('OMS-REG-PRCM-EVL-04.26 a "quote evaluated" entry holds old and new values', () => {
  it('a press sends only the new value of the one detail; the server keeps the old', () => {
    const change = pressDecision(TENDER, disqualified(), 'ACCEPTABLE');
    expect(change).toEqual({
      tenderId: TENDER,
      id: 'q1',
      evaluationOutcome: 'ACCEPTABLE',
    });
  });
});

describe('OMS-REG-PRCM-EVL-04.19 preferring a quote when another was logs both', () => {
  it('sends one change; the server moves (and logs) the other quote’s mark', () => {
    const change = pressDecision(TENDER, acceptable({ id: 'q2' }), 'PREFERRED');
    expect(change).toEqual({ tenderId: TENDER, id: 'q2', isPreferred: true });
  });
});

describe('OMS-REG-PRCM-EVL-04.20 a "quote evaluated" entry isn’t high risk', () => {
  it('judging needs no reason, the mark of a high-risk change', () => {
    expect(pressDecision(TENDER, quote(), 'DISQUALIFIED')).not.toHaveProperty(
      'reason'
    );
  });
});

describe('OMS-REG-PRCM-EVL-08.12 a quote’s decision is shown in words', () => {
  it('a badge under the supplier says it while the Decision column is out of sight', () => {
    expect(decisionBadgeText(acceptable(), false)).toBe('Acceptable');
    expect(decisionBadgeText(disqualified(), false)).toBe('Disqualified');
    expect(decisionBadgeText(preferred(), false)).toBe('Preferred');
  });
  it('no badge while the column is in view, nor for a quote not evaluated', () => {
    expect(decisionBadgeText(acceptable(), true)).toBeUndefined();
    expect(decisionBadgeText(quote(), false)).toBeUndefined();
  });
  it('the badge’s tone escalates a disqualification, the words carry the meaning', () => {
    expect(decisionBadgeTone(preferred())).toBe('neutral');
    expect(decisionBadgeTone(disqualified())).toBe('error');
  });
  it('read only, the decision reads as a word, "Not evaluated" included', () => {
    expect(decisionText(quote())).toBe('Not evaluated');
    expect(decisionText(preferred())).toBe('Preferred');
  });
  it('the star is named "Preferred" on hover and to screen readers', () => {
    expect(decisionOptionText('PREFERRED')).toBe('Preferred');
  });
});

describe('the decisions on a narrow screen', () => {
  it('a single-select over the same decisions, Not decided as its placeholder', () => {
    expect(decisionSelectOptions('COMPETITIVE').map(o => o.value)).toEqual([
      'DISQUALIFIED',
      'ACCEPTABLE',
      'PREFERRED',
    ]);
    expect(decisionSelectValue(quote())).toBe('');
    expect(decisionSelectValue(preferred())).toBe('PREFERRED');
    expect(selectDecision(TENDER, acceptable(), 'ACCEPTABLE')).toBeUndefined();
    expect(selectDecision(TENDER, quote(), 'PREFERRED')).toEqual({
      tenderId: TENDER,
      id: 'q1',
      isPreferred: true,
    });
  });
});

describe('the decisions on a competitive tender', () => {
  it('are Disqualified and Acceptable, then the star', () => {
    expect(decisionOptions('COMPETITIVE')).toEqual([
      'DISQUALIFIED',
      'ACCEPTABLE',
      'PREFERRED',
    ]);
  });
  it('are read only for every status a user without the ability sees', () => {
    const statuses: TenderStatus[] = [
      'RESPONSES_RECEIVED',
      'EVALUATION',
      'NEGOTIATION_AND_AWARD',
      'FINALISED',
    ];
    for (const status of statuses)
      expect(evaluationMode(status, false, PAST, NOW)).toBe('read');
  });
  it('a rejection the page has no words for shows the server’s', () => {
    expect(
      rejectionText({ __typename: 'SomethingElse', description: 'Nope' })
    ).toBe('Nope');
  });
});

describe('OMS-REG-PRCM-EVL-04.21 a saved quote stays where the page shows it', () => {
  it('the saved line’s quotes keep the order on screen', () => {
    const saved = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(inShownOrder(saved, ['c', 'a', 'b']).map(q => q.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });
  it('a quote the page hasn’t shown goes after them', () => {
    expect(
      inShownOrder([{ id: 'n' }, { id: 'a' }], ['a']).map(q => q.id)
    ).toEqual(['a', 'n']);
  });
});

// ui-surface EV2 › decision: the cross and tick side by side, or a
// single-select on a narrow screen.
describe('EV2 the Acceptable? column', () => {
  it('is wider on a narrow screen, where the decision is a single-select', () => {
    expect(decisionWidthRem(true)).toBeGreaterThan(decisionWidthRem(false));
  });

  it('offers the cross and the tick, and the star apart from them', () => {
    expect(verdictOptions('COMPETITIVE')).toEqual([
      'DISQUALIFIED',
      'ACCEPTABLE',
    ]);
    expect(offersPreferred('COMPETITIVE')).toBe(true);
  });

  it('offers the tick alone, and no star, on a direct-contracting tender', () => {
    expect(verdictOptions('DIRECT_CONTRACTING')).toEqual(['ACCEPTABLE']);
    expect(offersPreferred('DIRECT_CONTRACTING')).toBe(false);
  });

  it('says what the cross and the tick mean, on hover and to screen readers', () => {
    expect(decisionHint('ACCEPTABLE')).toBe(
      'Acceptable: meets the requirements'
    );
    expect(decisionHint('DISQUALIFIED')).toBe(
      "Disqualified: doesn't meet the requirements"
    );
  });
});

describe('OMS-REG-PRCM-EVL-04.29 the Note shows the comment on hover', () => {
  it('shows the comment', () => {
    expect(
      noteHoverText(quote({ evaluatorComment: 'Cold chain checked' }))
    ).toBe('Cold chain checked');
  });
  it('cuts a long comment to its first 160 characters', () => {
    const long = 'x'.repeat(200);
    const shown = noteHoverText(quote({ evaluatorComment: long }));
    expect(shown).toBe(`${'x'.repeat(160)}…`);
  });
  it('asks for a comment when there is none', () => {
    expect(noteHoverText(quote({ evaluatorComment: null }))).toBe(
      'Add an evaluator comment'
    );
    expect(noteHoverText(quote({ evaluatorComment: '  ' }))).toBe(
      'Add an evaluator comment'
    );
  });
});
