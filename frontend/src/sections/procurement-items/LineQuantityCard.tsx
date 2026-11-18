import { createSignal, Show, type Component } from 'solid-js';
import { formatNumber, t, tPlural } from '@/intl';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { InsetPanel } from '@/ui/layout/InsetPanel/InsetPanel';
import type { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { packsEnabled, roundingNote } from './lineQuantity';
import {
  offersLastPackSize,
  QUANTITY_FIELD,
  type createLineWindow,
} from './lineWindow';
import { EMPTY } from './LineItem';
import styles from './TenderLineWindow.module.css';

/**
 * The line window's Quantity card (spec/procurement/items ui-surface I2):
 * Pack size × Packs = Total, the unit inside the pack size and total boxes,
 * then the hints. A total that isn't whole packs shows rounded up once the
 * cursor leaves the box (the field keeps what is typed until then), and the
 * note under the boxes says what it was rounded from.
 */
export const LineQuantityCard: Component<{
  state: ReturnType<typeof createLineWindow>;
  totalFocus: ReturnType<typeof createFocusTarget>;
  cardClass: string;
}> = props => {
  // eslint-disable-next-line solid/reactivity -- one state object per window
  const state = props.state;
  // The note waits for the cursor to leave Total, as the box does.
  const [typingTotal, setTypingTotal] = createSignal(false);
  const unit = () => state.unitName() ?? undefined;
  const valueText = (value: number | undefined) =>
    value === undefined ? EMPTY : formatNumber(value);
  const withUnit = (value: number) =>
    [formatNumber(value), unit()].filter(Boolean).join(' ');

  const note = () =>
    typingTotal() ? undefined : roundingNote(state.draft.quantity);
  const lastPackSize = () => state.history()?.lastPackSize ?? undefined;

  return (
    <InsetPanel class={props.cardClass}>
      <section class={styles.cardSection}>
        <h3 class={styles.cardTitle}>{t('label.quantity')}</h3>
        <Show
          when={state.fields().quantity}
          fallback={
            <div class={styles.quantityRow} data-read-only="">
              <LabelledValue
                label={t('label.pack-size')}
                variant="field"
                data-testid="tender-line-pack-size"
              >
                {valueText(state.saved().quantity.packSize)}
              </LabelledValue>
              <span class={styles.operator} aria-hidden="true">
                ×
              </span>
              <LabelledValue
                label={t('tender.items.packs')}
                variant="field"
                data-testid="tender-line-packs"
              >
                {valueText(state.saved().quantity.numberOfPacks)}
              </LabelledValue>
              <span class={styles.operator} aria-hidden="true">
                =
              </span>
              <LabelledValue
                label={t('tender.items.total')}
                variant="field"
                data-testid="tender-line-total"
              >
                {state.saved().quantity.totalQuantity === undefined
                  ? EMPTY
                  : withUnit(state.saved().quantity.totalQuantity!)}
              </LabelledValue>
            </div>
          }
        >
          <div class={styles.quantityRow}>
            <NumberField
              label={t('label.pack-size')}
              {...QUANTITY_FIELD}
              width="full"
              endAdornment={unit()}
              data-testid="tender-line-pack-size"
              disabled={state.busy()}
              error={state.refusals.packSize}
              value={state.draft.quantity.packSize}
              onChange={state.setPackSize}
            />
            <span class={styles.operator} aria-hidden="true">
              ×
            </span>
            <NumberField
              label={t('tender.items.packs')}
              min={0}
              decimalLimit={0}
              width="full"
              placeholder={
                packsEnabled(state.draft.quantity)
                  ? undefined
                  : t('tender.items.pack-size-first')
              }
              data-testid="tender-line-packs"
              disabled={state.busy() || !packsEnabled(state.draft.quantity)}
              error={state.refusals.packs}
              value={state.draft.quantity.numberOfPacks}
              onChange={state.setPacks}
            />
            <span class={styles.operator} aria-hidden="true">
              =
            </span>
            <NumberField
              label={t('tender.items.total')}
              {...QUANTITY_FIELD}
              width="full"
              endAdornment={unit()}
              data-testid="tender-line-total"
              // A total is answered with whole packs (2,001 → 2,100), shown
              // once the cursor leaves the box.
              parentAnswersSynchronously
              ref={props.totalFocus.ref}
              disabled={state.busy()}
              error={state.refusals.total}
              value={state.draft.quantity.totalQuantity}
              onChange={state.setTotal}
              onFocus={() => setTypingTotal(true)}
              onBlur={() => setTypingTotal(false)}
            />
          </div>
        </Show>
        <div class={styles.hints}>
          <Show when={note()}>
            {rounded => (
              <p class={styles.hintStrong} data-testid="tender-line-rounded">
                {tPlural('tender.items.rounded-up-from', rounded().packs, {
                  from: formatNumber(rounded().from),
                  to: formatNumber(rounded().to),
                  unit: unit() ?? t('label.units'),
                  packSize: formatNumber(rounded().packSize),
                  count: formatNumber(rounded().packs),
                })}
              </p>
            )}
          </Show>
          <p data-testid="tender-line-pack-size-hint">
            <Show when={lastPackSize()}>
              {size => (
                <>
                  {t('tender.items.last-bought-in-packs', {
                    packSize: formatNumber(size()),
                  })}
                  <Show
                    when={offersLastPackSize(
                      size(),
                      state.draft.quantity.packSize,
                      state.fields().quantity && !state.busy()
                    )}
                  >
                    <span aria-hidden="true"> · </span>
                    <button
                      type="button"
                      class={styles.linkButton}
                      aria-label={t('tender.items.use-pack-size', {
                        packSize: formatNumber(size()),
                      })}
                      data-testid="tender-line-use-last-pack-size"
                      onClick={() => state.setPackSize(size())}
                    >
                      {t('tender.items.use')}
                    </button>
                  </Show>
                  {'. '}
                </>
              )}
            </Show>
            {t('tender.items.other-pack-sizes')}
          </p>
          <Show
            when={
              state.fields().quantity &&
              state.draft.quantity.totalQuantity === undefined
            }
          >
            <p data-testid="tender-line-quantity-later">
              {t('tender.items.quantity-later')}
            </p>
          </Show>
        </div>
      </section>
    </InsetPanel>
  );
};
