import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { countUnit } from './countUnit';

setDictionaries({ en: commonEn });
setLocale('en');

const DOSES = { kind: 'doses', dosesPerUnit: 10 } as const;

// spec/prescriptions rules › vaccines in doses; ui-surface S9 › vaccines in
// doses
describe('countUnit', () => {
  it('names doses for a vaccine counted in doses, pluralised on the figure', () => {
    expect(countUnit({ lens: DOSES, unitName: 'Vial' }, 1)).toBe('dose');
    expect(countUnit({ lens: DOSES, unitName: 'Vial' }, 30)).toBe('doses');
  });

  it('reads the plural with no figure, as the unit alone on a card or a line', () => {
    expect(countUnit({ lens: DOSES, unitName: 'Vial' })).toBe('doses');
  });

  it('names the unit as set up otherwise, never pluralised, and nothing for none', () => {
    const units = { kind: 'units' } as const;
    expect(countUnit({ lens: units, unitName: 'Tab' }, 30)).toBe('Tab');
    expect(countUnit({ lens: units, unitName: null }, 30)).toBe('');
    expect(countUnit({ lens: units, unitName: undefined })).toBe('');
  });
});
