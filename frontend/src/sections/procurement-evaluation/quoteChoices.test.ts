import { describe, expect, it } from 'vitest';
import { pressDecision, selectDecision } from './judging';
import type { LineQuote, PageLine } from './linePage';
import {
  choiceInput,
  choiceOf,
  lineAsChosen,
  quoteAsChosen,
  quoteChoiceKey,
  waitsOnServer,
  type QuoteChoice,
} from './quoteChoices';

// A press on the line page shown at once (#2926; core ui-surface S1 ›
// saving, evaluation ui-surface EV2 › decision, preferred and rank; cases
// EVL-04.32–.34, EVL-05.29). Only the pressed quote is shown changed; what
// the server does to the others shows once it answers.

const TENDER = 't1';

const quote = (over: Partial<LineQuote> = {}): LineQuote => ({
  id: 'q1',
  tenderLineId: 'l1',
  tenderSupplierId: 'ts1',
  supplierName: 'Aspen Pharmacare',
  supplierReference: null,
  evaluationOutcome: 'ACCEPTABLE',
  isPreferred: false,
  rank: null,
  isLowest: false,
  evaluatorComment: null,
  offeredNumberOfPacks: 50,
  offeredPackSize: 10,
  offeredQuantity: 500,
  pricePerPack: 10,
  currencyCode: 'USD',
  rate: 1,
  pricePerPackInStoreCurrency: 10,
  unitCost: 1,
  priceAdjustmentPercent: 0,
  adjustedUnitCost: 1,
  totalInQuoteCurrency: 500,
  totalInStoreCurrency: 500,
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

// Four acceptable quotes ranked by cost, as the server reads them with
// prices (by adjusted unit cost), and a fifth not yet evaluated.
const A = quote({
  id: 'a',
  supplierName: 'Aspen',
  adjustedUnitCost: 1,
  rank: 1,
  isLowest: true,
});
const B = quote({
  id: 'b',
  supplierName: 'Bayer',
  adjustedUnitCost: 1.2,
  rank: 2,
});
const C = quote({
  id: 'c',
  supplierName: 'Cipla',
  adjustedUnitCost: 1.5,
  rank: 3,
});
const D = quote({
  id: 'd',
  supplierName: 'Dr Reddy',
  adjustedUnitCost: 2,
  rank: 4,
});
const E = quote({
  id: 'e',
  supplierName: 'Emcure',
  adjustedUnitCost: 2.5,
  evaluationOutcome: 'NOT_EVALUATED',
  rank: null,
});

const line = (over: Partial<PageLine> = {}): PageLine => ({
  id: 'l1',
  lineNumber: 1,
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
  quoteCount: 5,
  quotes: [A, B, C, D, E],
  ...over,
});

/** Where a choice is made: a quote, on line l1 unless said. */
const on = (quoteId = 'e', lineId = 'l1') => ({ lineId, quoteId });

describe('OMS-REG-PRCM-EVL-04.32 a press shows on its quote at once', () => {
  it('turns each press into what the quote is to be, worked out from the quote as it shows', () => {
    expect(choiceOf('l1', pressDecision(TENDER, E, 'ACCEPTABLE'))).toEqual({
      lineId: 'l1',
      quoteId: 'e',
      field: 'outcome',
      value: 'ACCEPTABLE',
    });
    // Pressed again before it is saved: worked out from what shows, so it
    // clears it.
    const shown = quoteAsChosen(E, [
      { ...on(), field: 'outcome', value: 'ACCEPTABLE' },
    ]);
    expect(choiceOf('l1', pressDecision(TENDER, shown, 'ACCEPTABLE'))).toEqual({
      ...on(),
      field: 'outcome',
      value: 'NOT_EVALUATED',
    });
    expect(choiceOf('l1', pressDecision(TENDER, A, 'PREFERRED'))).toEqual({
      lineId: 'l1',
      quoteId: 'a',
      field: 'preferred',
      value: true,
    });
    expect(choiceOf('l1', selectDecision(TENDER, A, 'ACCEPTABLE'))).toBe(
      undefined
    );
    expect(choiceOf('l1', { tenderId: TENDER, id: 'b', rank: 1 })).toEqual({
      lineId: 'l1',
      quoteId: 'b',
      field: 'rank',
      value: 1,
    });
  });

  it('shows the quote as chosen: preferred also acceptable and ranked 1', () => {
    expect(
      quoteAsChosen(E, [{ ...on(), field: 'preferred', value: true }])
    ).toMatchObject({
      isPreferred: true,
      evaluationOutcome: 'ACCEPTABLE',
      rank: 1,
    });
  });

  it('shows disqualified or not evaluated with no star and no rank', () => {
    const preferred = quote({ id: 'e', isPreferred: true, rank: 1 });
    for (const value of ['DISQUALIFIED', 'NOT_EVALUATED'] as const)
      expect(
        quoteAsChosen(preferred, [{ ...on(), field: 'outcome', value }])
      ).toMatchObject({
        evaluationOutcome: value,
        isPreferred: false,
        rank: null,
      });
  });

  it('applies the choices in the order made: the star after a cross shows preferred', () => {
    const shown = quoteAsChosen(E, [
      { ...on(), field: 'outcome', value: 'DISQUALIFIED' },
      { ...on(), field: 'preferred', value: true },
    ]);
    expect(shown).toMatchObject({
      isPreferred: true,
      evaluationOutcome: 'ACCEPTABLE',
    });
  });

  it('returns a quote with no choice saving as it came, so its row reads the store', () => {
    expect(
      quoteAsChosen(A, [{ ...on(), field: 'outcome', value: 'DISQUALIFIED' }])
    ).toBe(A);
    const l = line();
    expect(lineAsChosen(l, [])).toBe(l);
    expect(
      lineAsChosen(l, [
        { ...on('e', 'other'), field: 'outcome', value: 'ACCEPTABLE' },
      ])
    ).toBe(l);
    const chosen = lineAsChosen(l, [
      { ...on(), field: 'outcome', value: 'ACCEPTABLE' },
    ]);
    expect(chosen.quotes[0]).toBe(A);
    expect(chosen.quotes[4]).toMatchObject({ evaluationOutcome: 'ACCEPTABLE' });
  });
});

describe('OMS-REG-PRCM-EVL-04.33 the last press is the decision saved', () => {
  it("asks for what the quote isn't yet, from the quote as the save before left it", () => {
    expect(
      choiceInput(TENDER, line(), E, {
        ...on(),
        field: 'outcome',
        value: 'ACCEPTABLE',
      })
    ).toEqual({ tenderId: TENDER, id: 'e', evaluationOutcome: 'ACCEPTABLE' });
    // Already so (a press and its undo, then the press again): nothing to send.
    expect(
      choiceInput(TENDER, line(), A, {
        ...on('a'),
        field: 'outcome',
        value: 'ACCEPTABLE',
      })
    ).toBe(undefined);
    expect(
      choiceInput(TENDER, line(), A, {
        ...on('a'),
        field: 'preferred',
        value: true,
      })
    ).toEqual({ tenderId: TENDER, id: 'a', isPreferred: true });
    expect(
      choiceInput(TENDER, line(), A, {
        ...on('a'),
        field: 'preferred',
        value: false,
      })
    ).toBe(undefined);
  });

  it("keys the outcome, the star and the rank apart, so one doesn't replace another", () => {
    const keys = [
      quoteChoiceKey({ ...on(), field: 'outcome', value: 'ACCEPTABLE' }),
      quoteChoiceKey({ ...on(), field: 'preferred', value: true }),
      quoteChoiceKey({ ...on(), field: 'rank', value: 1 }),
    ];
    expect(new Set(keys).size).toBe(3);
  });
});

describe('OMS-REG-PRCM-EVL-05.29 a rank chosen shows at once; the others wait on the server', () => {
  it('shows the chosen rank on its quote', () => {
    expect(
      quoteAsChosen(C, [{ ...on('c'), field: 'rank', value: 1 }]).rank
    ).toBe(1);
  });

  it('asks for the rank in its turn, bounded by the line as it then is', () => {
    expect(
      choiceInput(TENDER, line(), C, { ...on('c'), field: 'rank', value: 1 })
    ).toEqual({ tenderId: TENDER, id: 'c', rank: 1 });
    // The line has fewer acceptable quotes by then: no longer a rank it can
    // take.
    expect(
      choiceInput(TENDER, line({ quotes: [A, C] }), C, {
        ...on('c'),
        field: 'rank',
        value: 4,
      })
    ).toBe(undefined);
  });

  it("marks every other quote's rank and star as waiting while a press on the line is saving", () => {
    const choices: QuoteChoice[] = [{ ...on('c'), field: 'rank', value: 1 }];
    expect(waitsOnServer(choices, 'l1', 'a', 'rank')).toBe(true);
    expect(waitsOnServer(choices, 'l1', 'a', 'preferred')).toBe(true);
    // The quote's own choice shows as chosen, not waiting.
    expect(waitsOnServer(choices, 'l1', 'c', 'rank')).toBe(false);
    // Another line's press, or none, leaves the ranks as final.
    expect(waitsOnServer(choices, 'l2', 'a', 'rank')).toBe(false);
    expect(waitsOnServer([], 'l1', 'a', 'rank')).toBe(false);
  });
});
