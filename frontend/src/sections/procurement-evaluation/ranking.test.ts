import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { rejectionText, savedLine } from './judging';
import {
  lineReadKey,
  quoteSort,
  rankText,
  showsRankCheapestFirst,
  type LineQuote,
  type PageLine,
} from './linePage';
import {
  acceptableQuoteCount,
  canChooseRank,
  rankCell,
  rankChange,
  rankOptions,
  rankSelectValue,
  rereadsAfterRejection,
  returnToCostOrder,
} from './ranking';

// Ranking quotes on the line page (spec/procurement/evaluation rules
// § ranking quotes; ui-surface EV2 › quotes), from the behaviours' briefs:
// case EVL-05. The server ranks; these tests pin what the page asks it for,
// which control it offers, and that it shows the ranks the server answers
// with rather than working out its own.

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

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

/** The page's merge of a saved line (EvaluateLine › saved runs savedLine):
 *  the server's quotes, in the order on screen. */
const afterSave = (shown: PageLine, answer: PageLine): LineQuote[] =>
  savedLine(shown, answer)?.quotes ?? [];

const ranksById = (quotes: readonly LineQuote[]) =>
  Object.fromEntries(quotes.map(q => [q.id, rankText(q)]));

describe('OMS-REG-PRCM-EVL-05.1 acceptable quotes are ranked from the lowest unit cost', () => {
  it('reads the quotes by rank with prices, and shows the rank the server gave each', () => {
    expect(quoteSort(undefined, true)).toEqual({
      key: 'rank',
      desc: false,
    });
    // Read in rank order, each row shows the rank the server gave it.
    expect(line().quotes.map(q => q.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(ranksById(line().quotes)).toEqual({
      a: '1',
      b: '2',
      c: '3',
      d: '4',
      e: '—',
    });
  });
  it('shows ranks only with prices', () => {
    expect(rankCell(line(), A, false, 'edit')).toBe('after-prices');
    expect(rankCell(line(), A, false, 'read')).toBe('after-prices');
    expect(rankCell(line(), A, true, 'edit')).not.toBe('after-prices');
  });
});

describe('OMS-REG-PRCM-EVL-05.2 equal adjusted unit costs are ranked by supplier name, A to Z', () => {
  const tiedA = quote({
    id: 'x',
    supplierName: 'Aspen',
    adjustedUnitCost: 1,
    rank: 1,
  });
  const tiedZ = quote({
    id: 'y',
    supplierName: 'Zenith',
    adjustedUnitCost: 1,
    rank: 2,
  });
  it("keeps the server's ranks for two equal-cost quotes, whatever order the rows are in", () => {
    // Sorted by supplier, Z to A: Zenith's row is first, still ranked 2.
    const shown = line({ quotes: [tiedZ, tiedA] });
    // A save answers in the server's own order, Aspen first.
    const merged = afterSave(shown, line({ quotes: [tiedA, tiedZ] }));
    expect(merged.map(q => q.supplierName)).toEqual(['Zenith', 'Aspen']);
    expect(ranksById(merged)).toEqual({ x: '1', y: '2' });
  });
  it('works out no rank of its own: the ranks shown are the ones the answer carries', () => {
    const shown = line({ quotes: [tiedA, tiedZ] });
    const answer = line({
      quotes: [
        { ...tiedA, rank: 2 },
        { ...tiedZ, rank: 1 },
      ],
    });
    expect(ranksById(afterSave(shown, answer))).toEqual({ x: '2', y: '1' });
  });
});

describe("OMS-REG-PRCM-EVL-05.25 a supplier's equal-cost quotes are ranked by manufacturer, A to Z", () => {
  it("keeps the server's ranks for one supplier's two equal-cost quotes, whatever order the rows are in", () => {
    const byAbbott = quote({
      id: 'm1',
      manufacturer: 'Abbott',
      manufacturerName: 'Abbott',
      rank: 1,
    });
    const byZydus = quote({
      id: 'm2',
      manufacturer: 'Zydus',
      manufacturerName: 'Zydus',
      rank: 2,
    });
    const shown = line({ quotes: [byZydus, byAbbott] });
    const merged = afterSave(shown, line({ quotes: [byAbbott, byZydus] }));
    expect(merged.map(q => q.manufacturerName)).toEqual(['Zydus', 'Abbott']);
    expect(ranksById(merged)).toEqual({ m1: '1', m2: '2' });
  });
});

describe('OMS-REG-PRCM-EVL-05.4 a quote that stops being acceptable loses its rank, and those after it move up', () => {
  it('shows the closed-up ranks the server answers with', () => {
    const shown = line();
    // B disqualified: it has no rank, C and D move up one place.
    const answer = line({
      quotes: [
        A,
        { ...B, evaluationOutcome: 'DISQUALIFIED', rank: null },
        { ...C, rank: 2 },
        { ...D, rank: 3 },
        E,
      ],
    });
    const merged = afterSave(shown, answer);
    expect(ranksById(merged)).toEqual({
      a: '1',
      b: '—',
      c: '2',
      d: '3',
      e: '—',
    });
    // The select now offers 1 to 3.
    expect(rankOptions({ quotes: merged }).map(o => o.value)).toEqual([
      '1',
      '2',
      '3',
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-05.5 giving a quote a rank by hand puts it in that place', () => {
  it('asks the server for that rank alone', () => {
    expect(rankChange(TENDER, line(), C, '1')).toEqual({
      tenderId: TENDER,
      id: 'c',
      rank: 1,
    });
  });
  it('asks nothing when the pick is the rank already', () => {
    expect(rankChange(TENDER, line(), C, '3')).toBeUndefined();
  });
});

describe("OMS-REG-PRCM-EVL-05.6 the quote that held the place takes the other's old place", () => {
  it('shows the swap the server answers with, rows staying where they are', () => {
    const shown = line();
    const answer = line({
      isRankedByHand: true,
      // The server's own order, by supplier name, not the page's.
      quotes: [{ ...A, rank: 3 }, B, { ...C, rank: 1 }, D, E].reverse(),
    });
    const merged = afterSave(shown, answer);
    expect(merged.map(q => q.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(rankText(merged[0])).toBe('3');
    expect(rankText(merged[2])).toBe('1');
    expect(ranksById(merged)).toEqual({
      a: '3',
      b: '2',
      c: '1',
      d: '4',
      e: '—',
    });
  });
});

describe('OMS-REG-PRCM-EVL-05.7 giving a rank by hand leaves every other rank as it was', () => {
  it("sends only the one quote's rank, and shows the others as the server left them", () => {
    const input = rankChange(TENDER, line(), C, '1');
    expect(Object.keys(input ?? {}).sort()).toEqual(['id', 'rank', 'tenderId']);
    const answer = line({
      isRankedByHand: true,
      quotes: [{ ...A, rank: 3 }, B, { ...C, rank: 1 }, D, E],
    });
    const merged = afterSave(line(), answer);
    expect(rankText(merged[1])).toBe('2');
    expect(rankText(merged[3])).toBe('4');
  });
});

describe('OMS-REG-PRCM-EVL-05.8 a rank below 1 or above the number of acceptable quotes is rejected', () => {
  it('offers only 1 to the number of acceptable quotes', () => {
    expect(acceptableQuoteCount(line())).toBe(4);
    expect(rankOptions(line()).map(o => o.value)).toEqual(['1', '2', '3', '4']);
  });
  it('sends no rank out of range', () => {
    expect(rankChange(TENDER, line(), C, '0')).toBeUndefined();
    expect(rankChange(TENDER, line(), C, '5')).toBeUndefined();
    expect(rankChange(TENDER, line(), C, '1.5')).toBeUndefined();
    expect(rankChange(TENDER, line(), C, '')).toBeUndefined();
  });
  it("says what the server's rejection means", () => {
    expect(
      rejectionText({
        __typename: 'TenderQuoteRankOutOfRange',
        description: 'Rank out of range',
        acceptableQuoteCount: 4,
      })
    ).toBe('A rank must be from 1 to 4, the number of acceptable quotes.');
    expect(
      rejectionText({
        __typename: 'RankedQuoteMustBeAcceptable',
        description: 'x',
      })
    ).toBe('Only an acceptable quote can be ranked.');
  });
  it('reads the line again after a rank rejection, so the choices match what the rejection says', () => {
    // Another session disqualified B: the server counts three acceptable
    // quotes while the page still offers four.
    expect(
      rereadsAfterRejection({ __typename: 'TenderQuoteRankOutOfRange' })
    ).toBe(true);
    expect(
      rereadsAfterRejection({ __typename: 'RankedQuoteMustBeAcceptable' })
    ).toBe(true);
    // A rejection that says nothing of the line's ranks reads nothing again.
    expect(rereadsAfterRejection({ __typename: 'TenderIsFinalised' })).toBe(
      false
    );
    expect(rereadsAfterRejection({ __typename: 'PriceAdjustmentTooLow' })).toBe(
      false
    );
    // Read again, the select offers 1 to 3.
    const reread = line({
      quotes: [
        A,
        { ...B, evaluationOutcome: 'DISQUALIFIED', rank: null },
        { ...C, rank: 2 },
        { ...D, rank: 3 },
        E,
      ],
    });
    expect(rankOptions(reread).map(o => o.value)).toEqual(['1', '2', '3']);
  });
});

describe('OMS-REG-PRCM-EVL-05.9 Rank cheapest first is offered only on a line ranked by hand', () => {
  it('shows on a line ranked by hand, with prices, while the ranks can be changed', () => {
    const byHand = line({ isRankedByHand: true });
    expect(showsRankCheapestFirst(byHand, true, true)).toBe(true);
    expect(showsRankCheapestFirst(line(), true, true)).toBe(false);
    expect(showsRankCheapestFirst(byHand, false, true)).toBe(false);
    expect(showsRankCheapestFirst(byHand, true, false)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-05.10 while ranks follow cost, a rate change re-ranks the line', () => {
  it('re-reads the line when the rates are confirmed again', () => {
    const read = {
      storeId: 's1',
      tenderId: TENDER,
      tenderLineId: 'l1',
      sort: quoteSort(undefined, true),
    };
    expect(
      lineReadKey({ ...read, ratesConfirmedAt: '2026-11-12T01:00:00' })
    ).not.toBe(
      lineReadKey({ ...read, ratesConfirmedAt: '2026-11-12T02:00:00' })
    );
  });
  it('shows the ranks the re-read answers with', () => {
    // After the rate change D is cheapest: the server ranks it first.
    const reread = line({
      quotes: [
        { ...D, rank: 1 },
        { ...A, rank: 2 },
        { ...B, rank: 3 },
        { ...C, rank: 4 },
        E,
      ],
    });
    expect(ranksById(afterSave(line(), reread))).toEqual({
      a: '2',
      b: '3',
      c: '4',
      d: '1',
      e: '—',
    });
  });
});

describe('OMS-REG-PRCM-EVL-05.11 while ranks follow cost, a price adjustment re-ranks the line', () => {
  it("shows the ranks the adjustment's answer carries for every quote", () => {
    // A +100%: now the dearest, it drops to last, the rest move up.
    const answer = line({
      quotes: [
        { ...A, priceAdjustmentPercent: 100, adjustedUnitCost: 2, rank: 4 },
        { ...B, rank: 1 },
        { ...C, rank: 2 },
        { ...D, rank: 3 },
        E,
      ],
    });
    expect(ranksById(afterSave(line(), answer))).toEqual({
      a: '4',
      b: '1',
      c: '2',
      d: '3',
      e: '—',
    });
  });
});

describe('OMS-REG-PRCM-EVL-05.12 while ranks follow cost, correcting a price on Source re-ranks the line', () => {
  it('reads the line afresh, showing the ranks the server gives, not the ones last shown', () => {
    // Back from Source, the page reads the line again: the ranks come from
    // that read as they are.
    const reread = line({
      quotes: [{ ...A, rank: 2 }, { ...B, rank: 1 }, C, D, E],
    });
    const shown = afterSave(line(), reread);
    expect(ranksById(shown)).toEqual({
      a: '2',
      b: '1',
      c: '3',
      d: '4',
      e: '—',
    });
    expect(shown.map(q => q.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe("OMS-REG-PRCM-EVL-05.13 once ranked by hand, a rate change doesn't re-rank the line", () => {
  it('shows the hand-given ranks the re-read keeps, even where cost says otherwise', () => {
    // C ranked first by hand; the re-read after a rate change keeps it there
    // although A is cheaper. The page works out no ranks of its own.
    const reread = line({
      isRankedByHand: true,
      quotes: [{ ...A, rank: 3 }, B, { ...C, rank: 1 }, D, E],
    });
    expect(reread.quotes[0].adjustedUnitCost).toBeLessThan(
      reread.quotes[2].adjustedUnitCost ?? 0
    );
    expect(rankText(reread.quotes[2])).toBe('1');
    expect(showsRankCheapestFirst(reread, true, true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-05.14 on a line ranked by hand, a newly acceptable quote is ranked last', () => {
  it('shows the last rank the server gives the newly acceptable quote, and offers it', () => {
    const byHand = line({
      isRankedByHand: true,
      quotes: [{ ...A, rank: 3 }, B, { ...C, rank: 1 }, D, E],
    });
    const answer = line({
      isRankedByHand: true,
      quotes: [
        { ...A, rank: 3 },
        B,
        { ...C, rank: 1 },
        D,
        { ...E, evaluationOutcome: 'ACCEPTABLE', rank: 5 },
      ],
    });
    const merged = afterSave(byHand, answer);
    expect(rankText(merged[4])).toBe('5');
    expect(rankOptions({ quotes: merged }).map(o => o.value)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    expect(rankSelectValue(merged[4])).toBe('5');
  });
});

describe('OMS-REG-PRCM-EVL-05.15 returning a line to cost order ranks its quotes from the lowest adjusted unit cost', () => {
  it('asks the server to return the line to cost order, and nothing else', () => {
    expect(returnToCostOrder(TENDER, line())).toEqual({
      tenderId: TENDER,
      id: 'l1',
      returnToCostOrder: true,
    });
  });
  it('shows the cost order the server answers with, and no longer offers Rank cheapest first', () => {
    const byHand = line({
      isRankedByHand: true,
      quotes: [{ ...A, rank: 3 }, B, { ...C, rank: 1 }, D, E],
    });
    const answer = line({ isRankedByHand: false });
    expect(ranksById(afterSave(byHand, answer))).toEqual({
      a: '1',
      b: '2',
      c: '3',
      d: '4',
      e: '—',
    });
    expect(showsRankCheapestFirst(answer, true, true)).toBe(false);
  });
});

describe('OMS-REG-PRCM-EVL-05.16 after a return to cost order, a rate change re-ranks again', () => {
  it('re-reads a line that follows cost when the rates change, and shows the new ranks', () => {
    const read = {
      storeId: 's1',
      tenderId: TENDER,
      tenderLineId: 'l1',
      sort: quoteSort(undefined, true),
    };
    expect(lineReadKey({ ...read, ratesConfirmedAt: 'before' })).not.toBe(
      lineReadKey({ ...read, ratesConfirmedAt: 'after' })
    );
    const reread = line({
      isRankedByHand: false,
      quotes: [
        { ...A, rank: 4 },
        { ...B, rank: 1 },
        { ...C, rank: 2 },
        { ...D, rank: 3 },
        E,
      ],
    });
    expect(ranksById(afterSave(line(), reread))).toMatchObject({
      a: '4',
      b: '1',
    });
  });
});

describe('OMS-REG-PRCM-EVL-05.17 returning to cost order adds a "tender line\'s evaluation changed" entry', () => {
  it("is one change of the line's evaluation, which the server logs", () => {
    // The page sends one updateTenderLineEvaluation, carrying no note change,
    // so the entry the server adds is the return to cost order's alone.
    const input = returnToCostOrder(TENDER, line({ isRankedByHand: true }));
    expect(input).not.toHaveProperty('evaluationNote');
    expect(input.returnToCostOrder).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-05.18 a rank by hand adds a "quote evaluated" entry for that quote', () => {
  it('is one change of that quote, carrying only its rank, which the server logs', () => {
    const input = rankChange(TENDER, line(), C, '1');
    expect(input?.id).toBe('c');
    expect(input).not.toHaveProperty('evaluationOutcome');
    expect(input).not.toHaveProperty('evaluatorComment');
    expect(input).not.toHaveProperty('priceAdjustmentPercent');
  });
});

describe('OMS-REG-PRCM-EVL-05.20 a rank can be chosen only on a line with at least two acceptable quotes', () => {
  it('offers the select on an acceptable quote of a line with two or more', () => {
    expect(canChooseRank(line(), A)).toBe(true);
    expect(rankCell(line(), A, true, 'edit')).toBe('select');
  });
  it('shows the rank as a value on a line with one acceptable quote', () => {
    const one = line({
      quotes: [
        { ...A, rank: 1 },
        { ...B, evaluationOutcome: 'NOT_EVALUATED', rank: null },
      ],
    });
    expect(canChooseRank(one, one.quotes[0])).toBe(false);
    expect(rankCell(one, one.quotes[0], true, 'edit')).toBe('value');
  });
  it("shows nothing for a quote that isn't acceptable", () => {
    expect(canChooseRank(line(), E)).toBe(false);
    expect(rankCell(line(), E, true, 'edit')).toBe('none');
  });
  it("shows the rank as a value when the ranks can't be changed", () => {
    expect(rankCell(line(), A, true, 'read')).toBe('value');
    expect(rankCell(line(), A, true, 'closed')).toBe('value');
  });
});

describe('OMS-REG-PRCM-EVL-05.23 a line\'s first rank by hand adds a "ranks now set by hand" entry', () => {
  it("sends the first rank by hand as a quote's rank, which the server logs for the line too", () => {
    const costRanked = line({ isRankedByHand: false });
    expect(rankChange(TENDER, costRanked, B, '1')).toEqual({
      tenderId: TENDER,
      id: 'b',
      rank: 1,
    });
  });
  it('offers Rank cheapest first once the answer says the line is ranked by hand', () => {
    const answer = line({ isRankedByHand: true });
    expect(showsRankCheapestFirst(answer, true, true)).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-05.26 the preferred quote is ranked 1, the rest after it', () => {
  // The server ranks; the page shows the ranks it answers with. C, the
  // third cheapest, preferred: it is 1 and the others keep their order.
  const answer = line({
    quotes: [
      { ...A, rank: 2 },
      { ...B, rank: 3 },
      { ...C, rank: 1, isPreferred: true },
      { ...D, rank: 4 },
      E,
    ],
  });
  it('shows the ranks the server answers with, the preferred quote 1', () => {
    expect(ranksById(afterSave(line(), answer))).toEqual({
      a: '2',
      b: '3',
      c: '1',
      d: '4',
      e: '—',
    });
  });
  it('shows the preferred quote’s 1 as a number, not a choice', () => {
    const preferred = answer.quotes[2]!;
    expect(canChooseRank(answer, preferred)).toBe(false);
    expect(rankCell(answer, preferred, true, 'edit')).toBe('value');
  });
});

describe('OMS-REG-PRCM-EVL-05.28 neither the preferred quote’s 1 nor a way to it is offered by hand', () => {
  const withPreferred = line({
    quotes: [{ ...A, isPreferred: true }, B, C, D, E],
  });
  it('offers 2 to the number of acceptable quotes while the line has a preferred quote', () => {
    expect(rankOptions(withPreferred).map(option => option.value)).toEqual([
      '2',
      '3',
      '4',
    ]);
    expect(rankOptions(line()).map(option => option.value)).toEqual([
      '1',
      '2',
      '3',
      '4',
    ]);
  });
  it('asks for no rank that would move the preferred quote, or give 1 to another', () => {
    expect(rankChange('t1', withPreferred, B, '1')).toBeUndefined();
    expect(
      rankChange('t1', withPreferred, withPreferred.quotes[0]!, '3')
    ).toBeUndefined();
    expect(rankChange('t1', withPreferred, C, '2')).toEqual({
      tenderId: 't1',
      id: 'c',
      rank: 2,
    });
  });
  it('reads the line again when the server refuses, its preferred quote unseen', () => {
    const refused = {
      __typename: 'PreferredQuoteRanksFirst',
      description: "The line's preferred quote is ranked first",
    };
    expect(rereadsAfterRejection(refused)).toBe(true);
    expect(rejectionText(refused)).toBe(
      'The preferred quote is always ranked first.'
    );
  });
});
