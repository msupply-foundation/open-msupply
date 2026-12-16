import type { EvaluateQuoteInput } from './judging';
import type { LineQuote, PageLine } from './linePage';
import { rankChange } from './ranking';

/*
 * A press on the line page shown at once (spec/procurement ui-surface S1 ›
 * saving; evaluation ui-surface EV2 › decision, preferred and rank; #2926).
 * Each press of a decision, the star or a rank is a choice: what the user
 * wants the quote's outcome, preferred mark or rank to be, worked out from
 * the quote as it shows. The quote shows its choices at once, saved one at a
 * time behind the line's other saves (createLatestSaves). Only the pressed
 * quote is shown changed: what the server does to the line's other quotes
 * (a rank moving, the preferred mark leaving another quote) shows once it
 * answers, and their Pref · Rank shows as waiting until then.
 */

type EvaluationOutcome = LineQuote['evaluationOutcome'];

/** What a press asks a quote to be, on the line it was made on. */
export type QuoteChoice = { lineId: string; quoteId: string } & (
  | { field: 'outcome'; value: EvaluationOutcome }
  | { field: 'preferred'; value: boolean }
  | { field: 'rank'; value: number }
);

/** The field a choice is to: a newer choice for it replaces an older. */
export const quoteChoiceKey = (choice: QuoteChoice): string =>
  `${choice.lineId}:${choice.quoteId}:${choice.field}`;

/**
 * The choice a press's change makes (`pressDecision`, `selectDecision`,
 * `rankChange`, worked out from the quote as it shows), or undefined when it
 * changes nothing.
 */
export const choiceOf = (
  lineId: string,
  input: EvaluateQuoteInput | undefined
): QuoteChoice | undefined => {
  if (!input) return undefined;
  const quoteId = input.id;
  if (input.isPreferred != null)
    return { lineId, quoteId, field: 'preferred', value: input.isPreferred };
  if (input.evaluationOutcome != null)
    return {
      lineId,
      quoteId,
      field: 'outcome',
      value: input.evaluationOutcome,
    };
  if (input.rank != null)
    return { lineId, quoteId, field: 'rank', value: input.rank };
  return undefined;
};

/**
 * The quote as the user last chose it: its choices still saving, in the order
 * made, over the quote as the server has it. Marking a quote preferred also
 * marks it acceptable and ranks it first; marking it anything but acceptable
 * takes the preferred mark and the rank off (evaluation rules § judging a
 * quote, § ranking quotes). A quote with no choice saving is returned as it
 * came, so its row reads the page's store.
 */
export const quoteAsChosen = (
  quote: LineQuote,
  choices: readonly QuoteChoice[]
): LineQuote =>
  choices.reduce<LineQuote>((shown, choice) => {
    if (choice.quoteId !== quote.id) return shown;
    switch (choice.field) {
      case 'outcome':
        return choice.value === 'ACCEPTABLE'
          ? { ...shown, evaluationOutcome: choice.value }
          : {
              ...shown,
              evaluationOutcome: choice.value,
              isPreferred: false,
              rank: null,
            };
      case 'preferred':
        return choice.value
          ? {
              ...shown,
              isPreferred: true,
              evaluationOutcome: 'ACCEPTABLE',
              rank: 1,
            }
          : { ...shown, isPreferred: false };
      case 'rank':
        return { ...shown, rank: choice.value };
    }
  }, quote);

/** The line with its quotes as chosen: what the rank choices are worked out
 *  from. As it came while nothing is saving. */
export const lineAsChosen = (
  line: PageLine,
  choices: readonly QuoteChoice[]
): PageLine => {
  const mine = choices.filter(choice => choice.lineId === line.id);
  if (mine.length === 0) return line;
  return {
    ...line,
    quotes: line.quotes.map(quote => quoteAsChosen(quote, mine)),
  };
};

/**
 * What a choice asks the server for, from the quote and line as the saves
 * before it left them; undefined when the quote is so already, or the rank is
 * no longer one the line's quotes can take (rankChange).
 */
export const choiceInput = (
  tenderId: string,
  line: Pick<PageLine, 'quotes'>,
  quote: LineQuote,
  choice: QuoteChoice
): EvaluateQuoteInput | undefined => {
  const base = { tenderId, id: quote.id };
  switch (choice.field) {
    case 'outcome':
      return quote.evaluationOutcome === choice.value
        ? undefined
        : { ...base, evaluationOutcome: choice.value };
    case 'preferred':
      return quote.isPreferred === choice.value
        ? undefined
        : { ...base, isPreferred: choice.value };
    case 'rank':
      return rankChange(tenderId, line, quote, String(choice.value));
  }
};

/**
 * Whether a quote's rank or preferred mark is waiting on the server: a choice
 * on its line is saving, and none of them is this quote's own choice for it,
 * which shows as chosen. The answer may move it, so it isn't shown as final.
 */
export const waitsOnServer = (
  choices: readonly QuoteChoice[],
  lineId: string,
  quoteId: string,
  field: 'rank' | 'preferred'
): boolean => {
  const onLine = choices.filter(choice => choice.lineId === lineId);
  return (
    onLine.length > 0 &&
    !onLine.some(choice => choice.quoteId === quoteId && choice.field === field)
  );
};
