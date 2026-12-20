import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import commonFr from '@/intl/locales/fr/common.json';
import { reportLabel } from './reportLabel';

setDictionaries({ en: commonEn, fr: commonFr });

describe('reportLabel', () => {
  it('falls back to the server name for a code with no label', () => {
    setLocale('en');
    expect(reportLabel({ code: 'a-custom-report', name: 'My report' })).toBe(
      'My report'
    );
  });

  it('covers OMS-REG-DIS-10.21: the standard prescription form is listed as a Prescription', () => {
    // An older server can still hold the form under its first name.
    const form = { code: 'prescription-request', name: 'Prescription Request' };
    setLocale('en');
    expect(reportLabel(form)).toBe('Prescription');
    setLocale('fr');
    expect(reportLabel(form)).toBe('Ordonnance');
  });
});
