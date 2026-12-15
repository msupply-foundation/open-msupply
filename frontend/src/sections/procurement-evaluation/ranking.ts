import type {
  EvaluateQuoteInput,
  EvaluationMode,
  LineEvaluationInput,
} from './judging';
import { isAcceptable, type LineQuote, type PageLine } from './linePage';

/*
 * Ranking a tender line's quotes on the line page (spec/procurement/evaluation
 * rules § ranking quotes; ui-surface EV2 › preferred and rank). Plain
 * functions, so the rules are tested without a DOM. The server owns the order:
 * it ranks the preferred quote 1 and the rest by cost, swaps a rank given by
 * hand, ranks a newly acceptable quote last and closes the ranks up. The page
 * shows the ranks the server answers with and decides only what to ask it for
 * and which control to offer.
 */

/** How many of the line's quotes are acceptable: the highest rank. */
export const acceptableQuoteCount = (line: Pick<PageLine, 'quotes'>): number =>
  line.quotes.filter(isAcceptable).length;

/** Whether the line has a preferred quote, which holds rank 1. */
export const hasPreferredQuote = (line: Pick<PageLine, 'quotes'>): boolean =>
  line.quotes.some(quote => quote.isPreferred);

/**
 * A rank can be chosen only for an acceptable quote on a line with at least
 * two acceptable quotes (EVL-05.20): with one there is nothing to put it
 * ahead of. The preferred quote's 1 can't be changed (EVL-05.28).
 */
export const canChooseRank = (
  line: Pick<PageLine, 'quotes'>,
  quote: LineQuote
): boolean =>
  isAcceptable(quote) && !quote.isPreferred && acceptableQuoteCount(line) >= 2;

/**
 * What a quote's Pref · Rank cell shows (ui-surface EV2 › preferred and rank):
 * - `none`: nothing, for a quote that isn't acceptable.
 * - `after-prices`: price blind, where a rank would give away the order of
 *   costs: "After prices", or "Preferred" on the preferred quote.
 * - `select`: the star and a choice of rank, while the ranks can be changed.
 * - `value`: the star and the rank.
 */
export type RankCell = 'none' | 'after-prices' | 'select' | 'value';

export const rankCell = (
  line: Pick<PageLine, 'quotes'>,
  quote: LineQuote,
  showPrices: boolean,
  mode: EvaluationMode
): RankCell => {
  if (!isAcceptable(quote)) return 'none';
  if (!showPrices) return 'after-prices';
  return mode === 'edit' && canChooseRank(line, quote) ? 'select' : 'value';
};

/**
 * The rank select's choices: 1 to the number of acceptable quotes, less 1
 * while the line has a preferred quote, which holds it.
 */
export const rankOptions = (
  line: Pick<PageLine, 'quotes'>
): { value: string; label: string }[] => {
  const first = hasPreferredQuote(line) ? 2 : 1;
  return Array.from(
    { length: acceptableQuoteCount(line) - first + 1 },
    (_, index) => {
      const rank = String(first + index);
      return { value: rank, label: rank };
    }
  );
};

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
  if (quote.isPreferred || (rank === 1 && hasPreferredQuote(line)))
    return undefined;
  return { tenderId, id: quote.id, rank };
};

/**
 * Rank cheapest first: the line returns to cost order, after its preferred
 * quote, and follows cost from then on (EVL-05.15, 05.16).
 */
export const returnToCostOrder = (
  tenderId: string,
  line: Pick<PageLine, 'id'>
): LineEvaluationInput => ({ tenderId, id: line.id, returnToCostOrder: true });

/**
 * Whether a rank rejection means the page's line is out of date, so it is read
 * again: the server counted a different number of acceptable quotes than the
 * page shows, the quote is no longer acceptable, or the line has a preferred
 * quote the page doesn't show (another session judged it since). Read again,
 * the rank choices match what the rejection says.
 */
export const rereadsAfterRejection = (error: { __typename: string }): boolean =>
  error.__typename === 'TenderQuoteRankOutOfRange' ||
  error.__typename === 'RankedQuoteMustBeAcceptable' ||
  error.__typename === 'PreferredQuoteRanksFirst';

/**
 * The Pref · Rank column's width (rem): the star at the decision buttons'
 * size and the rank select at its small size, or "After prices" while price
 * blind.
 */
export const RANK_WIDTH_REM = 10;
/** The +/- % column's width (rem): the adjustment input at its small size. */
export const ADJUSTMENT_WIDTH_REM = 7;
