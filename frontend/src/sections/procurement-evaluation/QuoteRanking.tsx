import {
  createEffect,
  createSignal,
  Match,
  on,
  Switch,
  untrack,
} from 'solid-js';
import { t } from '@/intl';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { Select } from '@/ui/elements/selectors/Select';
import {
  ADJUSTMENT_DECIMALS,
  ADJUSTMENT_FLOOR,
  adjustmentCell,
  adjustmentError,
  EMPTY_ADJUSTMENT,
} from './adjustment';
import type { EvaluationMode } from './judging';
import {
  adjustmentText,
  rankText,
  type LineQuote,
  type PageLine,
} from './linePage';
import { rankCell, rankOptions, rankSelectValue } from './ranking';
import styles from './EvaluateLine.module.css';

/*
 * The line page's rank and price adjustment controls (spec/procurement/
 * evaluation ui-surface EV2 › quotes): each saved as it is made. They read the
 * quote from the page's store, so the line a save answers with changes them
 * in place rather than rebuilding the row (kdd/solid-reactivity-pitfalls › No
 * remounts on interaction).
 */

export interface QuoteRankProps {
  line: PageLine;
  quote: LineQuote;
  showPrices: boolean;
  mode: EvaluationMode;
  onRank: (value: string) => void;
}

/**
 * The Rank cell: a choice of 1 to the number of acceptable quotes on an
 * acceptable quote of a line with two or more of them, while the ranks can be
 * changed; otherwise the rank, or "—". Nothing while price blind.
 */
export const QuoteRank = (props: QuoteRankProps) => {
  const cell = () =>
    rankCell(props.line, props.quote, props.showPrices, props.mode);
  return (
    <Switch>
      <Match when={cell() === 'select'}>
        <span class={styles.rank} onClick={event => event.stopPropagation()}>
          <Select
            label={t('tender.evaluation.rank')}
            hideLabel
            size="small"
            testId="quote-rank"
            options={rankOptions(props.line)}
            value={rankSelectValue(props.quote)}
            onValueChange={value => props.onRank(value)}
          />
        </span>
      </Match>
      <Match when={cell() === 'value'}>
        <span data-testid="quote-rank">{rankText(props.quote)}</span>
      </Match>
    </Switch>
  );
};

export interface QuoteAdjustmentProps {
  quote: LineQuote;
  showPrices: boolean;
  mode: EvaluationMode;
  /** Saves the adjustment; resolves once the save is answered. */
  onSave: (value: number | undefined) => Promise<void>;
}

/**
 * The +/- % cell: a number input ending "%", saved when the user leaves it;
 * an adjustment of −100% or less is shown at the field and not saved. Read
 * only, the adjustment as "n%". Nothing while price blind.
 */
export const QuoteAdjustment = (props: QuoteAdjustmentProps) => {
  // What the field holds: the user's while they type, the quote's otherwise.
  const [draft, setDraft] = createSignal<number | undefined>(
    untrack(() => props.quote.priceAdjustmentPercent)
  );
  const [focused, setFocused] = createSignal(false);
  const resync = () => {
    if (!focused()) setDraft(props.quote.priceAdjustmentPercent);
  };
  // An adjustment saved, or one the server refused, shows as the server has it.
  createEffect(
    on(
      () => props.quote.priceAdjustmentPercent,
      () => untrack(resync),
      {
        defer: true,
      }
    )
  );
  const cell = () => adjustmentCell(props.showPrices, props.mode);
  return (
    <Switch>
      <Match when={cell() === 'value'}>
        <span data-testid="quote-adjustment">
          {adjustmentText(props.quote)}
        </span>
      </Match>
      <Match when={cell() === 'input'}>
        <span
          class={styles.adjustment}
          onClick={event => event.stopPropagation()}
        >
          <NumberField
            label={t('tender.evaluation.adjustment')}
            hideLabel
            size="small"
            data-testid="quote-adjustment"
            allowNegative
            decimalLimit={ADJUSTMENT_DECIMALS}
            min={ADJUSTMENT_FLOOR * 10}
            emptyValue={EMPTY_ADJUSTMENT}
            endAdornment="%"
            value={draft()}
            error={adjustmentError(draft())}
            onChange={setDraft}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              const value = draft();
              if (adjustmentError(value)) return;
              void props.onSave(value).finally(resync);
            }}
          />
        </span>
      </Match>
    </Switch>
  );
};
