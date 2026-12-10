import { createSignal, For, Show } from 'solid-js';
import { t, tPlural } from '@/intl';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Button } from '@/ui/elements/buttons/Button';
import { NumberField } from '@/ui/elements/inputs/NumberField';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { createMediaQuery } from '@/ui/utils/createMediaQuery';
import {
  amountLimit,
  canAddTyped,
  countsInDoses,
  enteredUnits,
  shownAmount,
  type MedicineCard,
} from './simpleDispensingLogic';
import {
  amountFigure,
  amountText,
  countUnit,
  countedOf,
  tidyUnit,
  unitValue,
} from './amountText';
import { CorrectStockAction } from './CorrectStockDialog';
import styles from './SimpleDispensing.module.css';

/*
 * The amount box (spec/prescriptions ui-surface S9): another amount for one
 * medicine, opened from its card or from the search. Its usual amounts first,
 * then a field for any other. Nothing is saved: an amount goes on the list,
 * and the box closes.
 */
export const AmountDialog = (props: {
  card: MedicineCard;
  /** Units still available: the medicine's stock less what the list holds. */
  available: number;
  /**
   * While the visit is being dispensed nothing can be added (rules ›
   * dispensing the visit).
   */
  locked: boolean;
  /**
   * Correct the stock from the box, when the amount typed is more than is
   * available or none is (rules › correcting the stock). `allowed` false
   * says who can instead. `open` gets the amount typed, which the notice
   * after saving counts as this patient's, and where focus goes once it saves.
   */
  correctStock: {
    storeId: string;
    allowed: boolean;
    open: (typed: number, refocus: () => void) => void;
  };
  onAdd: (units: number) => void;
  onClose: () => void;
}) => {
  const [typed, setTyped] = createSignal<number | undefined>();
  const amountField = createFocusTarget();
  const isTouch = createMediaQuery('(pointer: coarse)');

  // Amounts read and are typed in doses for a vaccine counted in doses
  // (rules › vaccines in doses); the box works in units.
  const counted = () => countedOf(props.card);
  const name = () => props.card.item.name;
  const amounts = () => props.card.medicine.amounts;
  const none = () => props.available <= 0;
  /** The amount typed, in units. */
  const typedUnits = () => enteredUnits(props.card, typed());
  const tooMany = () => (typedUnits() ?? 0) > props.available;
  const canAdd = () =>
    !props.locked && canAddTyped(typedUnits(), props.available);

  const add = () => {
    const units = typedUnits();
    if (units !== undefined && canAdd()) props.onAdd(units);
  };

  // Why a typed amount can't be added (rules › another amount, and other
  // medicines): the stock the system shows, and, once the list holds some of
  // it, how much that is and how much can still be added.
  const limitText = () => {
    const limit = amountLimit(props.card.stock, props.available);
    if (limit.selected <= 0)
      return amountText(counted(), 'messages.system-shows-only', limit.stock);
    return tidyUnit(
      tPlural(
        'messages.system-shows-only-selected',
        shownAmount(props.card, limit.selected),
        {
          quantity: amountFigure(counted(), limit.stock),
          unit: unitValue(counted(), limit.stock),
          selected: amountFigure(counted(), limit.selected),
          available: amountFigure(counted(), limit.upTo),
        }
      )
    );
  };

  // Under the field's error, or the notice that none is available.
  const correctAction = () => (
    <div>
      <CorrectStockAction
        storeId={props.correctStock.storeId}
        itemId={props.card.item.id}
        stock={props.card.stock}
        allowed={props.correctStock.allowed}
        disabled={props.locked}
        onCorrect={() =>
          props.correctStock.open(typedUnits() ?? 0, () => amountField.focus())
        }
      />
    </div>
  );

  return (
    <Dialog
      open
      onClose={() => props.onClose()}
      title={name()}
      width="form"
      testId="amount-modal"
      // With none available there is no field to land in.
      initialFocus={none() ? undefined : amountField}
      description={
        <span data-testid="amount-modal-stock">
          {props.card.item.code} ·{' '}
          {amountText(
            counted(),
            'label.amount-available',
            Math.max(props.available, 0)
          )}
        </span>
      }
      actions={
        <>
          <Button
            variant="secondary"
            confirms="cancel"
            data-testid="dialog-button-cancel"
            onClick={() => props.onClose()}
          >
            {t('button.cancel')}
          </Button>
          <Button
            confirms="plain"
            disabled={!canAdd()}
            data-testid="add-to-list-button"
            onClick={add}
          >
            {t('button.add-to-list')}
          </Button>
        </>
      }
    >
      <Show
        when={!none()}
        fallback={
          <div class={styles.amountBox}>
            <Alert severity="warning" compact testId="amount-modal-none">
              {t('messages.none-available', { item: name() })}
            </Alert>
            {correctAction()}
          </div>
        }
      >
        <div class={styles.amountBox}>
          <Show when={amounts().length > 0}>
            <div class={styles.amountChoices}>
              <span class={styles.amountChoicesLabel}>
                {t('label.choose-an-amount')}
              </span>
              <div class={styles.amounts}>
                {/* As on the card: the bare number, with the whole action as
                    the accessible name. */}
                <For each={amounts()}>
                  {amount => (
                    <Button
                      variant="secondary"
                      class={styles.key}
                      data-testid="amount-modal-amount-button"
                      disabled={props.locked || amount > props.available}
                      aria-label={amountText(
                        counted(),
                        'label.give-amount-of',
                        amount,
                        { item: name() }
                      )}
                      onClick={() => props.onAdd(amount)}
                    >
                      {amountFigure(counted(), amount)}
                    </Button>
                  )}
                </For>
              </div>
            </div>
          </Show>
          <NumberField
            ref={amountField.ref}
            label={t(
              amounts().length > 0
                ? 'label.or-type-an-amount'
                : 'label.type-an-amount'
            )}
            size={isTouch() ? 'default' : 'small'}
            width="short"
            // Whole doses (as the line editor's doses lens takes them).
            decimalLimit={countsInDoses(props.card) ? 0 : 2}
            endAdornment={countUnit(counted()) || undefined}
            value={typed()}
            onChange={setTyped}
            // Not clamped to what's available: the field says why the amount
            // can't be added rather than quietly changing it.
            error={tooMany() ? limitText() : undefined}
            errorTestId="amount-modal-error"
            data-testid="amount-modal-input"
          />
          <Show when={tooMany()}>{correctAction()}</Show>
        </div>
      </Show>
    </Dialog>
  );
};
