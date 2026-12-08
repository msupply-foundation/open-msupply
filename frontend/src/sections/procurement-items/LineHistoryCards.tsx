import { For, Match, Show, Switch, type Component } from 'solid-js';
import {
  formatNumber,
  localisedMonthYearShort,
  roundedText,
  t,
  tPlural,
} from '@/intl';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/ui/elements/accordion/Accordion';
import { CurrencyField } from '@/ui/elements/inputs/CurrencyField';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  ESTIMATED_PRICE_FIELD,
  estimatedPriceText,
  priceReferences,
  showsClosedPrice,
  usageChange,
  usageShown,
  type createLineWindow,
  type PriceReference,
} from './lineWindow';
import { EMPTY } from './LineItem';
import styles from './TenderLineWindow.module.css';

const PRICE_LABELS: Record<
  PriceReference['kind'],
  'tender.items.last-order' | 'tender.items.twelve-month-average'
> = {
  'last-purchase': 'tender.items.last-order',
  average: 'tender.items.twelve-month-average',
};

/** "Nov 2025 – Oct 2026": the 12 months from a period's first day. */
const monthRange = (start: string) => {
  const [year, month] = start.split('-').map(Number);
  const end = new Date(year!, month! - 1 + 11, 1);
  return t('tender.items.month-range', {
    start: localisedMonthYearShort(start),
    end: localisedMonthYearShort(end),
  });
};

/**
 * The line window's two cards that fold away (spec/procurement/items
 * ui-surface I2), both closed as it opens: Estimated price, its price on the
 * card once set, with the last purchase's and the 12-month average prices
 * that fill it; and Usage history, the store's use of the item over the last
 * two years. A value with no data is left out.
 */
export const LineHistoryCards: Component<{
  state: ReturnType<typeof createLineWindow>;
}> = props => {
  // eslint-disable-next-line solid/reactivity -- one state object per window
  const state = props.state;
  const unit = () => state.unitName() ?? undefined;
  const price = (value: number) => estimatedPriceText(value, EMPTY);
  // Use is often fractional (an average a month): shown at the store's
  // decimal places, marked when that rounds it.
  const quantity = (value: number) =>
    [roundedText(value), unit()].filter(Boolean).join(' ');
  const days = (count: number | null | undefined) =>
    count
      ? tPlural('tender.items.days', Math.round(count), {
          count: formatNumber(Math.round(count)),
        })
      : t('label.none');

  const usage = () => usageShown(state.historyRead(), state.history());

  const change = () => {
    const history = state.history();
    if (!history) return undefined;
    if (history.usedLast12Months != null && history.usedPrior12Months === 0)
      return t('tender.items.usage-none-before');
    const percent = usageChange(history);
    if (percent === undefined) return undefined;
    if (percent === 0) return t('tender.items.usage-same');
    return t(
      percent > 0 ? 'tender.items.usage-more' : 'tender.items.usage-less',
      { percent: formatNumber(Math.abs(percent)) }
    );
  };

  return (
    <Accordion variant="card" multiple class={styles.foldCards}>
      <AccordionItem value="estimated-price" class={styles.foldCard}>
        <AccordionTrigger class={styles.foldTrigger}>
          <span class={styles.foldTitle}>
            {t('tender.items.estimated-price-title')}
            <Show when={showsClosedPrice(state.draft.estimatedPrice)}>
              <span
                class={styles.foldValue}
                data-testid="tender-line-estimated-price-value"
              >
                {unit()
                  ? t('tender.items.price-per-unit-value', {
                      price: price(state.draft.estimatedPrice!),
                      unit: unit()!,
                    })
                  : price(state.draft.estimatedPrice!)}
              </span>
            </Show>
          </span>
        </AccordionTrigger>
        <AccordionContent>
          <Stack gap="md">
            <Show
              when={state.fields().estimatedPrice}
              fallback={
                <LabelledValue
                  label={priceLabel(unit())}
                  variant="field"
                  data-testid="tender-line-estimated-price"
                >
                  {estimatedPriceText(state.saved().estimatedPrice, EMPTY)}
                </LabelledValue>
              }
            >
              <CurrencyField
                label={priceLabel(unit())}
                {...ESTIMATED_PRICE_FIELD}
                width="short"
                data-testid="tender-line-estimated-price"
                disabled={state.busy()}
                error={state.refusals.estimatedPrice}
                value={state.draft.estimatedPrice}
                onChange={state.setEstimatedPrice}
              />
            </Show>
            <Show when={priceReferences(state.history()).length > 0}>
              <p
                class={styles.hintText}
                data-testid="tender-line-price-references"
              >
                <For each={priceReferences(state.history())}>
                  {(reference, index) => (
                    <span>
                      <Show when={index() > 0}>
                        <span aria-hidden="true"> · </span>
                      </Show>
                      {t(PRICE_LABELS[reference.kind])}{' '}
                      <Show
                        when={
                          state.fields().estimatedPrice &&
                          !state.busy() &&
                          state.draft.estimatedPrice !== reference.price
                        }
                        fallback={<strong>{price(reference.price)}</strong>}
                      >
                        <button
                          type="button"
                          class={styles.linkButton}
                          aria-label={t('tender.items.use-price', {
                            label: t(PRICE_LABELS[reference.kind]),
                            price: price(reference.price),
                          })}
                          data-testid={`tender-line-use-${reference.kind}-price`}
                          onClick={() =>
                            state.setEstimatedPrice(reference.price)
                          }
                        >
                          {price(reference.price)}
                        </button>
                      </Show>
                    </span>
                  )}
                </For>
              </p>
            </Show>
          </Stack>
        </AccordionContent>
      </AccordionItem>

      <AccordionItem value="usage-history" class={styles.foldCard}>
        <AccordionTrigger class={styles.foldTrigger}>
          {t('tender.items.usage-history')}
        </AccordionTrigger>
        <AccordionContent>
          <Switch>
            <Match when={usage() === 'loading'}>
              <p
                class={styles.hintText}
                data-testid="tender-line-usage-loading"
              >
                {t('loading')}
              </p>
            </Match>
            <Match when={usage() === 'failed'}>
              <p class={styles.hintText} data-testid="tender-line-usage-failed">
                {t('tender.items.history-not-loaded')}
              </p>
            </Match>
            <Match when={usage() === 'none'}>
              <p class={styles.hintText} data-testid="tender-line-no-usage">
                {t('tender.items.no-usage')}
              </p>
            </Match>
            <Match when={usage() === 'history' && state.history()}>
              {history => (
                <Stack gap="sm" data-testid="tender-line-usage-history">
                  <Show when={history().averageMonthlyConsumption || change()}>
                    <p class={styles.hintText}>
                      <Show when={history().averageMonthlyConsumption}>
                        {amc => (
                          <strong class={styles.hintStrong}>
                            {t('tender.items.average-a-month', {
                              quantity: roundedText(amc()),
                              unit: unit() ?? t('label.units'),
                            })}
                          </strong>
                        )}
                      </Show>
                      <Show
                        when={history().averageMonthlyConsumption && change()}
                      >
                        <span aria-hidden="true"> · </span>
                      </Show>
                      {change()}
                    </p>
                  </Show>
                  <table
                    class={styles.usageTable}
                    aria-label={t('tender.items.usage-history')}
                  >
                    <thead>
                      <tr>
                        <td />
                        <th scope="col">
                          {monthRange(history().last12MonthsStart)}
                        </th>
                        <th scope="col">
                          {monthRange(history().prior12MonthsStart)}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row">{t('tender.items.used')}</th>
                        <td>
                          {history().usedLast12Months == null
                            ? EMPTY
                            : quantity(history().usedLast12Months!)}
                        </td>
                        <td>
                          {history().usedPrior12Months == null
                            ? EMPTY
                            : quantity(history().usedPrior12Months!)}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">{t('label.days-out-of-stock')}</th>
                        <td
                          data-problem={
                            history().daysOutOfStockLast12Months
                              ? ''
                              : undefined
                          }
                        >
                          {history().daysOutOfStockLast12Months == null
                            ? EMPTY
                            : days(history().daysOutOfStockLast12Months)}
                        </td>
                        <td
                          data-problem={
                            history().daysOutOfStockPrior12Months
                              ? ''
                              : undefined
                          }
                        >
                          {history().daysOutOfStockPrior12Months == null
                            ? EMPTY
                            : days(history().daysOutOfStockPrior12Months)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <Show when={history().daysOutOfStockLast12Months}>
                    {count => (
                      <p
                        class={styles.hintStrong}
                        data-testid="tender-line-out-of-stock-note"
                      >
                        {tPlural(
                          'tender.items.out-of-stock-note',
                          Math.round(count()),
                          { count: formatNumber(Math.round(count())) }
                        )}
                      </p>
                    )}
                  </Show>
                </Stack>
              )}
            </Match>
          </Switch>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
};

/** "Price per tube", or "Estimated price per unit" with no unit name. */
const priceLabel = (unit: string | undefined) =>
  unit
    ? t('tender.items.price-per', { unit })
    : t('tender.items.estimated-price');
