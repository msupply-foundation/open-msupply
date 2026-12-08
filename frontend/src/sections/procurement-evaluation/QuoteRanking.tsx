import {
  createEffect,
  createSignal,
  Match,
  on,
  Show,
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
import { PreferredStar } from './QuoteJudging';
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
 * evaluation ui-surface EV2 › preferred and rank): each saved as it is made.
 * The adjustment isn't offered in v1 (rules § adjusted price), so the line
 * page has no +/- % column and nothing uses QuoteAdjustment (see the TO-DO
 * on QUOTE_COLUMN in linePage.ts).
 * They read the quote from the page's store, so the line a save answers with
 * changes them in place rather than rebuilding the row
 * (kdd/solid-reactivity-pitfalls › No remounts on interaction).
 */

export interface QuoteRankProps {
  line: PageLine;
  quote: LineQuote;
  showPrices: boolean;
  mode: EvaluationMode;
  /** Whether the Preferred star is offered (not on direct contracting). */
  offersPreferred: boolean;
  /** The rank waits on the server's answer to a press on the line: shown as
   *  waiting, not as final (quoteChoices.ts). */
  rankWaits?: boolean;
  /** The preferred mark waits on the server's answer, as the rank. */
  starWaits?: boolean;
  onRank: (value: string) => void;
  onPrefer: () => Promise<void> | void;
}

/**
 * The Pref · Rank cell (ui-surface EV2 › preferred and rank), for an
 * acceptable quote: with prices, the Preferred star, then a choice of rank
 * while the ranks can be changed, or the rank; price blind, "After prices",
 * or "Preferred" on the preferred quote, with the reason on hover. Nothing for
 * a quote that isn't acceptable. While a press on the line is saving, a rank
 * or mark the answer may move shows as waiting.
 */
export const QuoteRank = (props: QuoteRankProps) => {
  const cell = () =>
    rankCell(props.line, props.quote, props.showPrices, props.mode);
  return (
    <Switch>
      <Match when={cell() === 'after-prices'}>
        <span
          class={styles.afterPrices}
          data-testid="quote-rank-after-prices"
          title={t('tender.evaluation.after-prices-hint')}
          data-waits={props.starWaits ? '' : undefined}
          aria-busy={props.starWaits ? 'true' : undefined}
        >
          {props.quote.isPreferred
            ? t('tender.quote.preferred')
            : t('tender.evaluation.after-prices')}
        </span>
      </Match>
      <Match when={cell() === 'select' || cell() === 'value'}>
        <span
          class={styles.prefRank}
          onClick={event => event.stopPropagation()}
        >
          <Show when={props.offersPreferred}>
            <PreferredStar
              quote={props.quote}
              editable={props.mode === 'edit'}
              waits={props.starWaits}
              onPress={() => props.onPrefer()}
            />
          </Show>
          <Show
            when={cell() === 'select'}
            fallback={
              <span
                data-testid="quote-rank"
                data-waits={props.rankWaits ? '' : undefined}
                aria-busy={props.rankWaits ? 'true' : undefined}
              >
                {rankText(props.quote)}
              </span>
            }
          >
            <span
              class={styles.rank}
              data-waits={props.rankWaits ? '' : undefined}
              aria-busy={props.rankWaits ? 'true' : undefined}
            >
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
          </Show>
        </span>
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
