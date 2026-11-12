import type {
  EvaluateQuoteInput,
  EvaluationMode,
  LineEvaluationInput,
} from './judging';
import { isAcceptable, type LineQuote, type PageLine } from './linePage';

/*
 * Ranking a tender line's quotes on the line page (spec/procurement/evaluation
 * rules § ranking quotes; ui-surface EV2 › quotes). Plain functions, so the
 * rules are tested without a DOM. The server owns the order: it ranks by cost,
 * swaps a rank given by hand, ranks a newly acceptable quote last and closes
 * the ranks up. The page shows the ranks the server answers with and decides
 * only what to ask it for and which control to offer.
 */

/** How many of the line's quotes are acceptable: the highest rank. */
export const acceptableQuoteCount = (line: Pick<PageLine, 'quotes'>): number =>
  line.quotes.filter(isAcceptable).length;

/**
 * A rank can be chosen only for an acceptable quote on a line with at least
 * two acceptable quotes (EVL-05.20): with one there is nothing to put it
 * ahead of.
 */
export const canChooseRank = (
  line: Pick<PageLine, 'quotes'>,
  quote: LineQuote
): boolean => isAcceptable(quote) && acceptableQuoteCount(line) >= 2;

/**
 * What a quote's Rank cell shows (ui-surface EV2 › quotes):
 * - `hidden`: price blind, where a rank would give away the order of costs.
 * - `select`: the choice of 1 to the number of acceptable quotes, while the
 *   ranks can be changed, on an acceptable quote of a line with two or more.
 * - `value`: the rank, or "—" for a quote that has none.
 */
export type RankCell = 'hidden' | 'select' | 'value';

export const rankCell = (
  line: Pick<PageLine, 'quotes'>,
  quote: LineQuote,
  showPrices: boolean,
  mode: EvaluationMode
): RankCell => {
  if (!showPrices) return 'hidden';
  return mode === 'edit' && canChooseRank(line, quote) ? 'select' : 'value';
};

/** The rank select's choices: 1 to the number of acceptable quotes. */
export const rankOptions = (
  line: Pick<PageLine, 'quotes'>
): { value: string; label: string }[] =>
  Array.from({ length: acceptableQuoteCount(line) }, (_, index) => {
    const rank = String(index + 1);
    return { value: rank, label: rank };
  });

/** The rank as the select holds it: '' for a quote with none. */
export const rankSelectValue = (quote: LineQuote): string =>
  quote.rank === null ? '' : String(quote.rank);

/**
 * What picking a rank asks the server for: that rank, and nothing else.
 * Undefined when the pick is the quote's rank already, or isn't a rank the
 * line's quotes can take (1 to the number of acceptable quotes, EVL-05.8):
 * the select offers no other, and the server rejects one sent anyway.
 */
export const rankChange = (
  tenderId: string,
  line: Pick<PageLine, 'quotes'>,
  quote: LineQuote,
  value: string
): EvaluateQuoteInput | undefined => {
  const rank = Number(value);
  if (!Number.isInteger(rank) || rank === quote.rank) return undefined;
  if (rank < 1 || rank > acceptableQuoteCount(line)) return undefined;
  return { tenderId, id: quote.id, rank };
};

/**
 * Rank cheapest first: the line returns to cost order and follows cost from
 * then on (EVL-05.15, 05.16).
 */
export const returnToCostOrder = (
  tenderId: string,
  line: Pick<PageLine, 'id'>
): LineEvaluationInput => ({ tenderId, id: line.id, returnToCostOrder: true });

/**
 * Whether a rank rejection means the page's line is out of date, so it is read
 * again: the server counted a different number of acceptable quotes than the
 * page shows, or the quote is no longer acceptable (another session judged it
 * since). Read again, the rank choices match what the rejection says.
 */
export const rereadsAfterRejection = (error: { __typename: string }): boolean =>
  error.__typename === 'TenderQuoteRankOutOfRange' ||
  error.__typename === 'RankedQuoteMustBeAcceptable';

/**
 * The Rank and +/- % columns' widths (rem): the rank select and the
 * adjustment input at their small size. They show only with prices, so they
 * don't count against the price-blind row's 1180px budget
 * (linePage.QUOTE_WIDTH_REM).
 */
export const RANK_WIDTH_REM = 5.5;
export const ADJUSTMENT_WIDTH_REM = 7;
