import { t } from '@/intl';
import type { EvaluateQuoteInput, EvaluationMode } from './judging';
import type { LineQuote } from './linePage';

/*
 * A quote's price adjustment on the line page (spec/procurement/evaluation
 * rules § adjusted price; ui-surface EV2 › quotes): a percentage added to the
 * quote's unit cost, or taken off it, for comparing quotes. Plain functions,
 * so the rules are tested without a DOM. The server works out the adjusted
 * unit cost, the Lowest mark and the ranks; the page shows the line it
 * answers with.
 */

/** An adjustment must be more than this: −100% would make the quote free. */
export const ADJUSTMENT_FLOOR = -100;

/** The decimals an adjustment may be typed to. */
export const ADJUSTMENT_DECIMALS = 2;

/** The adjustment is an input while it can be changed, with prices shown. */
export const adjustmentEditable = (
  showPrices: boolean,
  mode: EvaluationMode
): boolean => showPrices && mode === 'edit';

/**
 * What a quote's +/- % cell shows (ui-surface EV2 › quotes), as rankCell does
 * for the Rank cell:
 * - `hidden`: price blind, where an adjustment would hint at the costs.
 * - `input`: the adjustment, while it can be changed.
 * - `value`: the adjustment as "n%".
 */
export type AdjustmentCell = 'hidden' | 'input' | 'value';

export const adjustmentCell = (
  showPrices: boolean,
  mode: EvaluationMode
): AdjustmentCell => {
  if (!showPrices) return 'hidden';
  return adjustmentEditable(showPrices, mode) ? 'input' : 'value';
};

/**
 * What an empty input stands for: no adjustment. A newly loaded quote's is 0
 * (EVL-06.1), and clearing the input sets it back to 0.
 */
export const EMPTY_ADJUSTMENT = 0;

/**
 * Shown at the field for an adjustment of −100% or less (EVL-06.4), which
 * isn't saved; undefined while the value is in range.
 */
export const adjustmentError = (
  value: number | undefined
): string | undefined =>
  value !== undefined && value <= ADJUSTMENT_FLOOR
    ? t('tender.evaluation.adjustment-too-low')
    : undefined;

/**
 * What leaving the adjustment asks the server for: the new percentage, and
 * nothing else. Undefined when it is the quote's adjustment already (leaving
 * an unchanged input saves and logs nothing) or out of range.
 */
export const adjustmentChange = (
  tenderId: string,
  quote: LineQuote,
  value: number | undefined
): EvaluateQuoteInput | undefined => {
  const next = value ?? EMPTY_ADJUSTMENT;
  if (adjustmentError(next) || next === quote.priceAdjustmentPercent)
    return undefined;
  return { tenderId, id: quote.id, priceAdjustmentPercent: next };
};
