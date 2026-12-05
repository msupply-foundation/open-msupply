import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale, tPlural } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  amountFigure,
  amountText,
  countUnit,
  tidyUnit,
  unitValue,
} from './amountText';

setDictionaries({ en: commonEn });
setLocale('en');

// A 10-dose vial counted in doses, and tablets counted as they are.
const VACCINE = {
  lens: { kind: 'doses', dosesPerUnit: 10 },
  unitName: 'Vial',
} as const;
const TABLETS = { lens: { kind: 'units' }, unitName: 'Tab' } as const;

// spec/prescriptions rules › vaccines in doses; ui-surface S9 › vaccines in
// doses
describe('how the Simple screen writes an amount', () => {
  it('names doses for a vaccine counted in doses, pluralised on the figure', () => {
    expect(countUnit(VACCINE, 0.1)).toBe('dose');
    expect(countUnit(VACCINE, 3)).toBe('doses');
  });

  it('reads the plural with no amount, as the unit alone on a card or a line', () => {
    expect(countUnit(VACCINE)).toBe('doses');
  });

  it('names the unit as set up otherwise, never pluralised, and nothing for none', () => {
    expect(countUnit(TABLETS, 30)).toBe('Tab');
    expect(countUnit({ lens: { kind: 'units' }, unitName: null }, 30)).toBe('');
    expect(countUnit({ lens: { kind: 'units' }, unitName: undefined })).toBe(
      ''
    );
  });

  it('shows units as doses for a vaccine, and as they are otherwise', () => {
    expect(amountFigure(VACCINE, 0.3)).toBe('3');
    expect(amountFigure(TABLETS, 20)).toBe('20');
  });

  it('fills a message with the figure and what it counts in', () => {
    expect(amountText(VACCINE, 'label.amount-left', 3)).toBe('30 doses left');
    expect(amountText(TABLETS, 'label.amount-left', 20)).toBe('20 Tab left');
    // No unit leaves no double space.
    expect(
      amountText(
        { lens: { kind: 'units' }, unitName: null },
        'label.amount-left',
        5
      )
    ).toBe('5 left');
    // With no amount, the unit alone.
    expect(amountText(VACCINE, 'label.how-many-are-there')).toBe(
      'How many doses are there?'
    );
  });

  // OMS-REG-DIS-12.427
  it('leaves the unit out cleanly for a medicine with no unit name', () => {
    const NO_UNIT = { lens: { kind: 'units' }, unitName: null } as const;
    expect(amountText(NO_UNIT, 'messages.stock-now-shows', 12)).toBe(
      'The system now shows only 12.'
    );
    expect(
      amountText(NO_UNIT, 'label.give-amount-of', 10, { item: 'Amoxicillin' })
    ).toBe('Give 10 of Amoxicillin');
    expect(amountText(NO_UNIT, 'label.how-many-are-there')).toBe(
      'How many are there?'
    );
    expect(amountText(NO_UNIT, 'label.units-available')).toBe('available');
    // A plural message filled by hand, as the amount box's limit is.
    expect(
      tidyUnit(
        tPlural('messages.system-shows-only-selected', 2, {
          quantity: '3',
          unit: unitValue(NO_UNIT, 3),
          selected: '2',
          available: '1',
        })
      )
    ).toBe(
      'The system shows only 3 in stock. 2 are selected, so you can add up to 1.'
    );
  });
});
