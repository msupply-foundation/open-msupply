import { localisedDateTime, t, type LocaleKey } from '@/intl';
import type {
  EvaluateTenderQuoteVariables,
  UpdateTenderLineEvaluationVariables,
} from './evaluation.generated';
import type { TenderStatus } from './evaluateList';
import { quotesCloseNotice } from './evaluateList';
import {
  decisionOf,
  decisionText,
  evaluationEditable,
  type LineQuote,
  type PageLine,
} from './linePage';
import { isDirectContracting, type SourcingType } from './priceBlind';

/*
 * Judging a tender line's quotes on the line page (spec/procurement/evaluation
 * rules § judging a quote, § comments and notes, § editing by status,
 * § direct contracting; ui-surface EV2 › decision, evaluator comment, line
 * details). Plain functions, so the rules are tested without a DOM: what each
 * press of a decision sends, what the page shows of a decision, when the
 * controls are open, the common comments, and what a rejection says. The
 * server applies every rule it owns (the preferred mark moving between quotes,
 * the move to Evaluation); this module decides what to ask it for.
 */

export type EvaluateQuoteInput = EvaluateTenderQuoteVariables['input'];
export type LineEvaluationInput = UpdateTenderLineEvaluationVariables['input'];

// ── When the controls are open ──────────────────────────────────────────────

/**
 * How the line page shows the decisions, ranks, adjustments, comments and
 * note (ui-surface EV2 › line page states):
 * - `edit`: the controls, open.
 * - `closed`: before the response deadline at Responses Received, for a user
 *   who may judge: the decisions show disabled with the notice's reason, the
 *   rest as read-only values.
 * - `read`: Finalised, before quotes, or without the "create and edit
 *   tenders" ability: the decision as a word, the rest as read-only values.
 */
export type EvaluationMode = 'edit' | 'closed' | 'read';

export const evaluationMode = (
  status: TenderStatus,
  canMutate: boolean,
  deadline: string | null,
  now: Date
): EvaluationMode => {
  if (evaluationEditable(status, canMutate, deadline, now)) return 'edit';
  return canMutate && status === 'RESPONSES_RECEIVED' ? 'closed' : 'read';
};

/**
 * Before the response deadline the line page says when evaluation opens: the
 * tab's notice, "Quotes close on … They can be evaluated after that.". It is
 * also the reason the disabled decisions give.
 */
export const evaluationOpensNotice = (
  status: TenderStatus,
  deadline: string | null,
  now: Date
): string | undefined => quotesCloseNotice(status, deadline, now);

/**
 * When the page next needs to look again at whether evaluation has opened:
 * the response deadline, while it is still ahead at Responses Received, in
 * milliseconds from now. Undefined when nothing will change by waiting, or
 * when the deadline is too far off for a timer (a reload reads it afresh).
 */
export const msUntilEvaluationOpens = (
  status: TenderStatus,
  deadline: string | null,
  now: Date
): number | undefined => {
  if (status !== 'RESPONSES_RECEIVED' || !deadline) return undefined;
  const wait = new Date(deadline).getTime() - now.getTime();
  // setTimeout holds at most 2^31 − 1 ms (about 24.8 days).
  return wait > 0 && wait < 2 ** 31 - 1 ? wait : undefined;
};

// ── The decision ────────────────────────────────────────────────────────────

/** A decision control: the cross, the tick and the Preferred star. */
export type DecisionOption = 'DISQUALIFIED' | 'ACCEPTABLE' | 'PREFERRED';

/**
 * The decisions offered: Disqualified and Acceptable, then the Preferred
 * star; on a direct-contracting tender Acceptable only, since its quote can't
 * be disqualified or preferred (rules § direct contracting).
 */
export const decisionOptions = (
  sourcingType: SourcingType
): readonly DecisionOption[] =>
  isDirectContracting(sourcingType)
    ? ['ACCEPTABLE']
    : ['DISQUALIFIED', 'ACCEPTABLE', 'PREFERRED'];

/** The Acceptable? column's cross and tick: the decisions less the star,
 *  which is in Pref · Rank. */
export const verdictOptions = (
  sourcingType: SourcingType
): readonly DecisionOption[] =>
  decisionOptions(sourcingType).filter(option => option !== 'PREFERRED');

/** Whether the Preferred star is offered: not on a direct-contracting
 *  tender. */
export const offersPreferred = (sourcingType: SourcingType): boolean =>
  decisionOptions(sourcingType).includes('PREFERRED');

/**
 * The Acceptable? column's width (rem): as narrow as its heading allows, with
 * the cross and tick side by side; wider on a narrow screen, where the
 * decision is a single-select.
 */
export const decisionWidthRem = (narrow: boolean): number =>
  narrow ? 10.5 : 8.5;

/**
 * Whether a decision control is lit. A preferred quote is acceptable, so it
 * shows both Acceptable and the star lit.
 */
export const isLit = (quote: LineQuote, option: DecisionOption): boolean => {
  switch (option) {
    case 'PREFERRED':
      return quote.isPreferred;
    case 'ACCEPTABLE':
      return quote.evaluationOutcome === 'ACCEPTABLE';
    case 'DISQUALIFIED':
      return quote.evaluationOutcome === 'DISQUALIFIED';
  }
};

/**
 * What one press of a decision control asks the server for: the quote's new
 * outcome or preferred mark, and nothing else (judging asks for no reason).
 * Pressing a lit Disqualified or Acceptable clears it, back to not evaluated;
 * pressing the lit star clears it back to acceptable. Pressing the star on a
 * quote that isn't acceptable marks it preferred, which the server also marks
 * acceptable, and takes the mark from the line's other preferred quote.
 */
export const pressDecision = (
  tenderId: string,
  quote: LineQuote,
  option: DecisionOption
): EvaluateQuoteInput => {
  const base = { tenderId, id: quote.id };
  if (option === 'PREFERRED')
    return { ...base, isPreferred: !quote.isPreferred };
  return {
    ...base,
    evaluationOutcome: isLit(quote, option) ? 'NOT_EVALUATED' : option,
  };
};

/** The decision as the narrow screen's single-select holds it: '' is not
 *  decided, its placeholder. */
export const decisionSelectValue = (quote: LineQuote): DecisionOption | '' => {
  const decision = decisionOf(quote);
  return decision === 'NOT_EVALUATED' ? '' : decision;
};

const OPTION_WORD: Record<DecisionOption, LocaleKey> = {
  DISQUALIFIED: 'tender.quote.disqualified',
  ACCEPTABLE: 'tender.quote.acceptable',
  PREFERRED: 'tender.quote.preferred',
};

/** A decision's word: the single-select's options and the star's name. */
export const decisionOptionText = (option: DecisionOption): string =>
  t(OPTION_WORD[option]);

const OPTION_HINT: Record<DecisionOption, LocaleKey> = {
  DISQUALIFIED: 'tender.evaluation.disqualified-hint',
  ACCEPTABLE: 'tender.evaluation.acceptable-hint',
  PREFERRED: 'tender.quote.preferred',
};

/** A decision button's name, on hover and to screen readers: what the cross
 *  and the tick mean ("Acceptable: meets the requirements"), the star's
 *  "Preferred". */
export const decisionHint = (option: DecisionOption): string =>
  t(OPTION_HINT[option]);

/** The narrow screen's single-select options, as the toggles offer them. */
export const decisionSelectOptions = (
  sourcingType: SourcingType
): { value: DecisionOption; label: string }[] =>
  decisionOptions(sourcingType).map(option => ({
    value: option,
    label: decisionOptionText(option),
  }));

/**
 * What picking from the narrow screen's single-select asks for. Acceptable
 * on a preferred quote takes its star away; clearing the pick sets the quote
 * back to not evaluated. Undefined when the pick is the decision already.
 */
export const selectDecision = (
  tenderId: string,
  quote: LineQuote,
  value: DecisionOption | ''
): EvaluateQuoteInput | undefined => {
  if (value === decisionSelectValue(quote)) return undefined;
  const base = { tenderId, id: quote.id };
  switch (value) {
    case '':
      return { ...base, evaluationOutcome: 'NOT_EVALUATED' };
    case 'PREFERRED':
      return { ...base, isPreferred: true };
    case 'ACCEPTABLE':
      return quote.isPreferred
        ? { ...base, isPreferred: false }
        : { ...base, evaluationOutcome: 'ACCEPTABLE' };
    case 'DISQUALIFIED':
      return { ...base, evaluationOutcome: 'DISQUALIFIED' };
  }
};

/**
 * The badge under the supplier's name while the Acceptable? column is scrolled
 * out of sight: the decision in words, so it is never told by the row's
 * colour alone. A quote not yet evaluated has none.
 */
export const decisionBadgeText = (
  quote: LineQuote,
  decisionInView: boolean
): string | undefined =>
  decisionInView || decisionOf(quote) === 'NOT_EVALUATED'
    ? undefined
    : decisionText(quote);

/** The badge's tone: disqualified escalated as an error, the rest neutral.
 *  The words carry the decision; the tone never replaces them. */
export const decisionBadgeTone = (quote: LineQuote): 'error' | 'neutral' =>
  decisionOf(quote) === 'DISQUALIFIED' ? 'error' : 'neutral';

/**
 * Whether a saved change can move the tender on: the first outcome recorded
 * at Responses Received moves it to Evaluation (core rules § status
 * lifecycle), so the frame re-reads the tender to show its new status. A
 * quote set back to not evaluated never moves it, nor back.
 */
export const movesTenderOn = (
  status: TenderStatus | undefined,
  input: EvaluateQuoteInput
): boolean =>
  status === 'RESPONSES_RECEIVED' &&
  (input.isPreferred === true ||
    input.evaluationOutcome === 'ACCEPTABLE' ||
    input.evaluationOutcome === 'DISQUALIFIED');

// ── Comments and notes ──────────────────────────────────────────────────────

/** The common comments, in the order ui-surface lists them. */
export const COMMON_COMMENT_KEYS: readonly LocaleKey[] = [
  'tender.evaluation.common-meets-specification',
  'tender.evaluation.common-pack-size-differs',
  'tender.evaluation.common-shelf-life-short',
  'tender.evaluation.common-not-registered',
  'tender.evaluation.common-incomplete-quote',
  'tender.evaluation.common-lead-time-long',
  'tender.evaluation.common-sample-needed',
];

export const commonComments = (): string[] =>
  COMMON_COMMENT_KEYS.map(key => t(key));

/** The most of a comment the Note shows on hover. */
const NOTE_PREVIEW_LENGTH = 160;

/**
 * What the Note shows on hover: the comment, its first 160 characters, or
 * "Add an evaluator comment" when there is none (ui-surface EV2 › evaluator
 * comment).
 */
export const noteHoverText = (quote: LineQuote): string => {
  const comment = normalised(quote.evaluatorComment);
  if (!comment) return t('tender.evaluation.add-evaluator-comment');
  return comment.length > NOTE_PREVIEW_LENGTH
    ? `${comment.slice(0, NOTE_PREVIEW_LENGTH).trimEnd()}…`
    : comment;
};

/**
 * Picking a common comment adds it to the end of the comment, after "; "
 * when there is one already.
 */
export const appendCommonComment = (
  comment: string | null | undefined,
  common: string
): string => {
  const current = (comment ?? '').trimEnd();
  return current ? `${current}; ${common}` : common;
};

/** Blank text is no text: the server clears a blank comment or note. */
const normalised = (text: string | null | undefined): string =>
  (text ?? '').trim();

/**
 * The change a comment typed in a quote's row asks for, when the user leaves
 * it; undefined when it is the comment already saved, so leaving an unchanged
 * comment logs nothing.
 */
export const commentChange = (
  tenderId: string,
  quote: LineQuote,
  text: string
): EvaluateQuoteInput | undefined =>
  normalised(text) === normalised(quote.evaluatorComment)
    ? undefined
    : {
        tenderId,
        id: quote.id,
        evaluatorComment: { value: normalised(text) || null },
      };

/** The change the line's evaluation note asks for, as a comment's. */
export const noteChange = (
  tenderId: string,
  line: PageLine,
  text: string
): LineEvaluationInput | undefined =>
  normalised(text) === normalised(line.evaluationNote)
    ? undefined
    : {
        tenderId,
        id: line.id,
        evaluationNote: { value: normalised(text) || null },
      };

/**
 * The comment's height in lines, from how many lines its text takes: at rest
 * a long comment shows its first four; while it is typed in it grows to about
 * eight, then scrolls. Never less than one.
 */
export const commentRows = (textLines: number, focused: boolean): number =>
  Math.max(1, Math.min(textLines, focused ? 8 : 4));

/** How many lines a text takes by its line breaks alone: the fallback while
 *  the box can't be measured. */
export const lineBreakCount = (text: string | null | undefined): number =>
  (text ?? '').split('\n').length;

// ── A saved line ────────────────────────────────────────────────────────────

/**
 * A save answers with the line, its quotes in the server's own order (by
 * supplier name), not the order the page asked for. The page keeps the order
 * it shows: the saved line's quotes are put in the order of the ids on
 * screen, any it hasn't shown after them.
 */
export const inShownOrder = <Q extends { id: string }>(
  quotes: readonly Q[],
  shownIds: readonly string[]
): Q[] => {
  const place = new Map(shownIds.map((id, index) => [id, index]));
  return [...quotes].sort(
    (a, b) =>
      (place.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
      (place.get(b.id) ?? Number.MAX_SAFE_INTEGER)
  );
};

/**
 * What the page shows once a save answers with its line: the server's line,
 * its quotes in the order on screen (inShownOrder), every rank and mark as the
 * server has them. Undefined when the answer is for a line no longer shown
 * (the user paged on while the save was in flight): it is not merged into
 * another line's page.
 */
export const savedLine = <
  L extends { id: string; quotes: readonly Q[] },
  Q extends { id: string },
>(
  shown: L | undefined,
  answer: L
): L | undefined => {
  if (!shown || shown.id !== answer.id) return undefined;
  return {
    ...answer,
    quotes: inShownOrder(
      answer.quotes,
      shown.quotes.map(quote => quote.id)
    ),
  };
};

// ── Rejections ──────────────────────────────────────────────────────────────

/** A rejection as the server sends it. The generated union lists only the
 *  errors the operation selects fields of; the others arrive too. */
export type EvaluationRejection = {
  __typename: string;
  description: string;
  responseDeadlineDatetime?: string;
  /** TenderQuoteRankOutOfRange: the highest rank the line's quotes can take. */
  acceptableQuoteCount?: number;
};

const REJECTION_KEY: Record<string, LocaleKey | undefined> = {
  TenderIsFinalised: 'messages.tender-finalised-notice',
  TenderEvaluationNotStarted: 'tender.evaluation.evaluation-not-started',
  OutcomeNotAllowedForDirectContracting:
    'tender.evaluation.direct-contracting-acceptable-only',
  PreferredQuoteMustBeAcceptable:
    'tender.evaluation.preferred-must-be-acceptable',
  RankedQuoteMustBeAcceptable:
    'tender.evaluation.ranked-quote-must-be-acceptable',
  PreferredQuoteRanksFirst: 'tender.evaluation.preferred-ranks-first',
  PriceAdjustmentTooLow: 'tender.evaluation.price-adjustment-too-low',
  RecordNotFound: 'messages.record-not-found',
};

/** What a rejected change says, in the user's language; any other rejection
 *  falls back to the server's description. */
export const rejectionText = (error: EvaluationRejection): string => {
  if (
    error.__typename === 'TenderResponseDeadlineNotPassed' &&
    error.responseDeadlineDatetime
  )
    return t('tender.evaluation.quotes-close-notice', {
      datetime: localisedDateTime(error.responseDeadlineDatetime),
    });
  if (
    error.__typename === 'TenderQuoteRankOutOfRange' &&
    error.acceptableQuoteCount !== undefined
  )
    return t('tender.evaluation.rank-out-of-range', {
      max: error.acceptableQuoteCount,
    });
  const key = REJECTION_KEY[error.__typename];
  return key ? t(key) : error.description;
};
