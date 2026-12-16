import { roundedText, t, tPlural, type LocaleKey } from '@/intl';
import type { AllocateUnit } from '@/domain/allocation';
import { shownAmount, type MedicineCard } from './simpleDispensingLogic';

/*
 * How the Simple screen writes an amount of a medicine (spec/prescriptions
 * rules › vaccines in doses): the screen holds units, and each figure is
 * shown in what the medicine counts in, doses for a vaccine counted in doses,
 * with the name of that unit. Every place that shows an amount goes through
 * these, so none of them reads a raw unit figure for a vaccine.
 */

/** What a medicine counts in: its lens, and its unit as set up. */
export interface Counted {
  lens: AllocateUnit;
  unitName: string | null | undefined;
}

/** What a card's medicine counts in; units with no name without a card. */
export const countedOf = (card: MedicineCard | undefined): Counted => ({
  lens: card?.lens ?? { kind: 'units' },
  unitName: card?.item.unitName,
});

/** Units as a figure on screen: rounded, in doses for a vaccine in doses. */
export const amountFigure = (counted: Counted, units: number): string =>
  roundedText(shownAmount(counted, units));

/**
 * The name of what an amount of units counts in: "dose" or "doses" for a
 * vaccine counted in doses, pluralised on the figure, and with no amount the
 * plural; otherwise the unit as the store set it up, never pluralised by the
 * app (#666), and empty for an item with none.
 */
export const countUnit = (counted: Counted, units?: number): string => {
  if (counted.lens.kind !== 'doses') return counted.unitName ?? '';
  return units === undefined
    ? t('label.doses-plural_other')
    : tPlural('label.doses-plural', shownAmount(counted, units));
};

// Stands in for a missing unit so it can be taken out with the space before it.
const NO_UNIT = '\uE000';

/** `{{unit}}`'s value: a mark `tidyUnit` takes out for an item with none. */
export const unitValue = (counted: Counted, units?: number): string =>
  countUnit(counted, units) || NO_UNIT;

/** Takes a missing unit out with the space before it ("only 12."). */
export const tidyUnit = (text: string): string =>
  text
    .replace(/\s*\uE000/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A message naming an amount: `{{quantity}}` is the figure for `units` (left
 * out with none) and `{{unit}}` what it counts in, beside any other values.
 */
export const amountText = (
  counted: Counted,
  key: LocaleKey,
  units?: number,
  values: Record<string, string> = {}
): string =>
  tidyUnit(
    t(key, {
      ...(units === undefined
        ? {}
        : { quantity: amountFigure(counted, units) }),
      unit: unitValue(counted, units),
      ...values,
    })
  );
