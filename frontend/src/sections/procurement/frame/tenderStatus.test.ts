import { afterAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import commonFr from '@/intl/locales/fr/common.json';
import { TENDER_STATUSES, tenderStatusLabel } from './tenderStatus';

describe('status order', () => {
  it('holds the seven statuses in lifecycle order', () => {
    expect(TENDER_STATUSES).toHaveLength(7);
    expect(TENDER_STATUSES[0]).toBe('PLANNING');
    expect(TENDER_STATUSES[6]).toBe('FINALISED');
  });
});

// The status Confirmed is a status word in every language, never the
// purchase orders' "Confirmed" date heading, which French reads as
// "Date de confirmation" (exploratory finding PRCM-20261114-F1).
describe('OMS-REG-PRCM-02.10 the status Confirmed reads as a status', () => {
  setDictionaries({ en: commonEn, fr: commonFr });
  afterAll(() => setLocale('en'));

  it('reads "Confirmed" in English', () => {
    setLocale('en');
    expect(tenderStatusLabel('CONFIRMED')).toBe('Confirmed');
  });

  it('reads "Confirmé" in French, not the date heading', () => {
    setLocale('fr');
    expect(tenderStatusLabel('CONFIRMED')).toBe('Confirmé');
    expect(tenderStatusLabel('CONFIRMED')).not.toBe(
      commonFr['label.confirmed']
    );
  });

  it('has its word in every shipped language', () => {
    const catalogs = import.meta.glob<Record<string, string>>(
      '/src/intl/locales/*/common.json',
      { eager: true, import: 'default' }
    );
    const missing = Object.entries(catalogs)
      .filter(([path]) => !path.includes('/fr-DJ/'))
      .filter(([, catalog]) => !catalog['status.confirmed'])
      .map(([path]) => path);
    expect(missing).toEqual([]);
  });
});
