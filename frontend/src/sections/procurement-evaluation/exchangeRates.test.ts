import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import { localisedDateTime } from '@/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  canConfirm,
  confirmedText,
  confirmRatesVariables,
  currentRatesPatch,
  dateEdit,
  dateError,
  invertPatch,
  orderRates,
  rateEdit,
  rateError,
  rateMuted,
  ratesInput,
  rateText,
  rejection,
  startDraft,
  type DraftRate,
  type ExchangeRate,
} from './exchangeRates';
import { browserTimezoneOffsetHours } from '../procurement-overview/tenderOverview';

// The Exchange rates window, from the behaviours' briefs
// (spec/procurement/evaluation cases EVL-01; ui-surface EV3).

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});
afterAll(() => setDictionaries({}));

const TODAY = '2026-11-11';

const rate = (
  code: string,
  over: Partial<Omit<ExchangeRate, 'currency'>> & {
    current?: number;
    currentDate?: string | null;
  } = {}
): ExchangeRate => ({
  id: `rate-${code}`,
  currencyId: `cur-${code}`,
  rate: 1.1195,
  rateDate: '2026-10-27',
  quoteCount: 0,
  ...over,
  currency: {
    id: `cur-${code}`,
    code,
    rate: over.current ?? 1.2,
    dateUpdated:
      over.currentDate === undefined ? '2026-11-01' : over.currentDate,
  },
});

/** A draft row with a patch applied, as the window's store writes it. */
const apply = (row: DraftRate, patch: Partial<DraftRate> | undefined) => ({
  ...row,
  ...patch,
});

describe('OMS-REG-PRCM-EVL-01.1 a rate for every currency the tender took', () => {
  it('lists a row for every rate the tender has', () => {
    const rates = [rate('EUR'), rate('GBP'), rate('AUD')];
    expect(
      orderRates(rates)
        .map(r => r.currency.code)
        .sort()
    ).toEqual(['AUD', 'EUR', 'GBP']);
  });
});

describe('OMS-REG-PRCM-EVL-01.2 each rate and its date as the tender took them', () => {
  it('shows the tender’s rate and date, to between four and six decimal places', () => {
    const eur = rate('EUR', { rate: 1.1195, rateDate: '2022-10-27' });
    const [row] = startDraft([eur]);
    expect(row).toMatchObject({ rate: 1.1195, rateDate: '2022-10-27' });
    expect(rateText(1.1195)).toBe('1.1195');
    expect(rateText(2)).toBe('2.0000');
    expect(rateText(1 / 0.7)).toBe('1.428571');
  });
});

describe('OMS-REG-PRCM-EVL-01.3 no rate for the store’s own currency', () => {
  it('lists only the currencies the tender has a rate for, adding none', () => {
    // The tender's rates never include the home currency; the window adds
    // no row of its own for it.
    const rates = [rate('EUR'), rate('GBP')];
    expect(orderRates(rates)).toHaveLength(2);
    expect(startDraft(rates)).toHaveLength(2);
  });
});

describe('OMS-REG-PRCM-EVL-01.10 open mSupply’s later rate leaves the tender’s alone', () => {
  it('shows the tender’s rate, not open mSupply’s current one', () => {
    const eur = rate('EUR', { rate: 1.1195, current: 1.25 });
    expect(startDraft([eur])[0]!.rate).toBe(1.1195);
    expect(ratesInput('t1', startDraft([eur]), [eur]).rates).toEqual([]);
  });
});

describe('OMS-REG-PRCM-EVL-01.15 each currency with how many quotes are in it', () => {
  it('lists those with quotes first, most first, then the rest A to Z, muted', () => {
    const rates = [
      rate('ZAR'),
      rate('EUR', { quoteCount: 1 }),
      rate('AUD'),
      rate('GBP', { quoteCount: 4 }),
    ];
    const ordered = orderRates(rates);
    expect(ordered.map(r => [r.currency.code, r.quoteCount])).toEqual([
      ['GBP', 4],
      ['EUR', 1],
      ['AUD', 0],
      ['ZAR', 0],
    ]);
    expect(ordered.map(rateMuted)).toEqual([false, false, true, true]);
  });
});

describe('OMS-REG-PRCM-EVL-01.5 a changed rate is sent to be kept', () => {
  it('sends the changed rate with its date, and leaves the unchanged ones out', () => {
    const eur = rate('EUR', { rate: 1.1195 });
    const gbp = rate('GBP', { rate: 1.3267 });
    const [eurRow, gbpRow] = startDraft([eur, gbp]);
    const changed = apply(eurRow!, rateEdit(eurRow!, 1.12, eur, TODAY));
    expect(ratesInput('t1', [changed, gbpRow!], [eur, gbp])).toEqual({
      tenderId: 't1',
      rates: [{ currencyId: 'cur-EUR', rate: 1.12, rateDate: TODAY }],
    });
  });

  it('stamps today on a changed rate until the user sets the date', () => {
    const eur = rate('EUR');
    const [row] = startDraft([eur]);
    const typed = apply(row!, rateEdit(row!, 1.3, eur, TODAY));
    expect(typed.rateDate).toBe(TODAY);
    const dated = apply(typed, dateEdit('2026-11-05'));
    expect(apply(dated, rateEdit(dated, 1.31, eur, TODAY)).rateDate).toBe(
      '2026-11-05'
    );
  });

  it('gives a rate typed back to the tender’s own its own date back', () => {
    const eur = rate('EUR', { rate: 1.1195, rateDate: '2026-10-27' });
    const [row] = startDraft([eur]);
    const typed = apply(row!, rateEdit(row!, 1.5, eur, TODAY));
    const back = apply(typed, rateEdit(typed, 1.1195, eur, TODAY));
    expect(back.rateDate).toBe('2026-10-27');
    expect(ratesInput('t1', [back], [eur]).rates).toEqual([]);
  });
});

describe('OMS-REG-PRCM-EVL-01.6 a rate of 0 or less is rejected', () => {
  it('shows "Must be more than 0" and keeps Confirm rates disabled', () => {
    const eur = rate('EUR');
    const [row] = startDraft([eur]);
    for (const bad of [0, -1, undefined]) {
      const edited = apply(row!, rateEdit(row!, bad, eur, TODAY));
      expect(rateError(edited)).toBe('Must be more than 0');
      expect(canConfirm([edited], [eur], TODAY)).toBe(false);
    }
    expect(rateError(row!)).toBeUndefined();
    expect(canConfirm([row!], [eur], TODAY)).toBe(true);
  });

  it('shows the server’s rejection at the rate it names', () => {
    expect(
      rejection({
        __typename: 'ExchangeRateNotPositive',
        description: 'Exchange rate not positive',
        currencyId: 'cur-EUR',
      })
    ).toEqual({
      currencyId: 'cur-EUR',
      field: 'rate',
      message: 'Must be more than 0',
    });
  });
});

describe('OMS-REG-PRCM-EVL-01.7 a rate dated later than today is rejected', () => {
  it('shows "Cannot be in the future" and keeps Confirm rates disabled', () => {
    const eur = rate('EUR');
    const [row] = startDraft([eur]);
    const future = apply(row!, dateEdit('2026-11-12'));
    expect(dateError(future, eur, TODAY)).toBe('Cannot be in the future');
    expect(canConfirm([future], [eur], TODAY)).toBe(false);
    expect(dateError(apply(row!, dateEdit(TODAY)), eur, TODAY)).toBeUndefined();
  });

  it('checks only a date the window changed, as the server does', () => {
    // The tender can hold a date after this user's today (a currency dated by
    // the UTC day, a user further east). Leaving it alone, or changing
    // another rate, must still confirm.
    const aud = rate('AUD', { rateDate: '2026-11-12' });
    const gbp = rate('GBP');
    const rows = startDraft([aud, gbp]);
    expect(dateError(rows[0]!, aud, TODAY)).toBeUndefined();
    const gbpChanged = apply(rows[1]!, rateEdit(rows[1]!, 1.4, gbp, TODAY));
    expect(canConfirm([rows[0]!, gbpChanged], [aud, gbp], TODAY)).toBe(true);
    expect(ratesInput('t1', [rows[0]!, gbpChanged], [aud, gbp]).rates).toEqual([
      { currencyId: 'cur-GBP', rate: 1.4, rateDate: TODAY },
    ]);
    // Moving it to another date after today is a change, and is rejected.
    const moved = apply(rows[0]!, dateEdit('2026-11-13'));
    expect(dateError(moved, aud, TODAY)).toBe('Cannot be in the future');
    expect(canConfirm([moved, gbpChanged], [aud, gbp], TODAY)).toBe(false);
  });

  it('sends the browser’s offset, so the server counts today in the user’s zone', () => {
    const at = (offsetMinutes: number) =>
      Object.assign(new Date('2026-11-11T12:00:00Z'), {
        getTimezoneOffset: () => offsetMinutes,
      });
    const input = { tenderId: 't1', rates: [] };
    for (const offset of [-780, 300, 0]) {
      expect(confirmRatesVariables('s1', input, at(offset))).toEqual({
        storeId: 's1',
        input,
        timezoneOffset: browserTimezoneOffsetHours(at(offset)),
      });
    }
    expect(confirmRatesVariables('s1', input, at(-780)).timezoneOffset).toBe(
      13
    );
    expect(confirmRatesVariables('s1', input, at(300)).timezoneOffset).toBe(-5);
  });

  it('requires a date, even on a row left alone', () => {
    const eur = rate('EUR');
    const [row] = startDraft([eur]);
    const cleared = apply(row!, dateEdit(null));
    expect(dateError(cleared, eur, TODAY)).toBe('Required');
    expect(canConfirm([cleared], [eur], TODAY)).toBe(false);
  });

  it('shows the server’s rejection at the date it names', () => {
    expect(
      rejection({
        __typename: 'ExchangeRateDateAfterToday',
        description: 'Exchange rate date after today',
        currencyId: 'cur-EUR',
      })
    ).toMatchObject({ field: 'date', message: 'Cannot be in the future' });
  });

  it('shows a rejection naming no currency over the rates, in the user’s language', () => {
    expect(
      rejection({
        __typename: 'TenderIsFinalised',
        description: 'The tender is finalised and can no longer be changed',
      })
    ).toEqual({ message: commonEn['messages.tender-finalised-notice'] });
    expect(
      rejection({
        __typename: 'TenderHasNotReachedResponsesReceived',
        description: 'server words',
      }).message
    ).toBe(commonEn['tender.evaluation.exchange-rates-before-quotes']);
    expect(
      rejection({
        __typename: 'TenderHasNoExchangeRates',
        description: 'server words',
      }).message
    ).toBe(commonEn['tender.evaluation.no-exchange-rates']);
  });

  it('falls back to the server’s description for a rejection with no key', () => {
    expect(
      rejection({ __typename: 'SomethingNew', description: 'Something new' })
    ).toEqual({ message: 'Something new' });
  });
});

describe('OMS-REG-PRCM-EVL-01.8 confirming records when the rates were confirmed', () => {
  it('reads "Last confirmed" with the date and time once confirmed', () => {
    const at = '2026-11-11T09:30:00Z';
    expect(confirmedText(at)).toBe(`Last confirmed ${localisedDateTime(at)}.`);
  });
});

describe('OMS-REG-PRCM-EVL-01.9 confirming with no rate changed still confirms', () => {
  it('sends Confirm rates with no rates when none changed', () => {
    const rates = [rate('EUR'), rate('GBP')];
    expect(ratesInput('t1', startDraft(rates), rates)).toEqual({
      tenderId: 't1',
      rates: [],
    });
    // Confirming without opening Edit rates sends none either.
    expect(ratesInput('t1', [], rates)).toEqual({ tenderId: 't1', rates: [] });
  });
});

describe('OMS-REG-PRCM-EVL-01.14 the confirmation carries each changed rate', () => {
  it('sends each changed rate and date, once per currency, for the log’s old and new', () => {
    const eur = rate('EUR', { rate: 1.1 });
    const gbp = rate('GBP', { rate: 1.3 });
    const aud = rate('AUD', { rate: 0.7 });
    const rows = startDraft([eur, gbp, aud]);
    const edited = [
      apply(rows[0]!, rateEdit(rows[0]!, 1.15, eur, TODAY)),
      rows[1]!,
      apply(rows[2]!, dateEdit('2026-11-01')),
    ];
    expect(ratesInput('t1', edited, [eur, gbp, aud]).rates).toEqual([
      { currencyId: 'cur-EUR', rate: 1.15, rateDate: TODAY },
      { currencyId: 'cur-AUD', rate: 0.7, rateDate: '2026-11-01' },
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-01.16 Use current mSupply rates fills each rate and date', () => {
  it('takes open mSupply’s current rate and date for every currency', () => {
    const eur = rate('EUR', {
      rate: 1.1,
      current: 1.25,
      currentDate: '2026-11-03',
    });
    const gbp = rate('GBP', { rate: 1.3, current: 1.3, currentDate: null });
    const rows = startDraft([eur, gbp]);
    const filled = [
      apply(rows[0]!, currentRatesPatch(eur, TODAY)),
      apply(rows[1]!, currentRatesPatch(gbp, TODAY)),
    ];
    expect(filled.map(r => [r.rate, r.rateDate])).toEqual([
      [1.25, '2026-11-03'],
      // A currency with no date in open mSupply takes today.
      [1.3, TODAY],
    ]);
  });
});

describe('OMS-REG-PRCM-EVL-01.17 Invert changed rates replaces each changed rate with 1 ÷ it', () => {
  it('inverts only the rates changed in the window, at full precision, dated today', () => {
    const eur = rate('EUR', { rate: 1.1195 });
    const gbp = rate('GBP', { rate: 1.3267 });
    const rows = startDraft([eur, gbp]);
    const typed = apply(rows[0]!, dateEdit('2026-11-02'));
    const changed = apply(typed, rateEdit(typed, 0.8, eur, TODAY));
    const inverted = apply(changed, invertPatch(changed, eur, TODAY));
    expect(inverted.rate).toBe(1 / 0.8);
    expect(inverted.rateDate).toBe(TODAY);
    expect(invertPatch(rows[1]!, gbp, TODAY)).toBeUndefined();
  });

  it('leaves a rate that isn’t above 0 alone', () => {
    const eur = rate('EUR');
    const [row] = startDraft([eur]);
    expect(
      invertPatch(apply(row!, rateEdit(row!, 0, eur, TODAY)), eur, TODAY)
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-EVL-01.19 Cancel keeps none of the changes', () => {
  // The window mounts only while open (`<Show when={ratesOpen()}>`), so Cancel
  // drops its draft with it; that part is walked live. What this module owns is
  // that a draft never shares the tender's own rates, which the window's store
  // writes in place.
  it('keeps the tender’s own rates untouched by edits to a draft', () => {
    const eur = rate('EUR', { rate: 1.1195, rateDate: '2026-10-27' });
    const rates = [eur];
    const [row] = startDraft(rates);
    Object.assign(row!, rateEdit(row!, 9, eur, TODAY));
    expect(row).toMatchObject({ rate: 9, rateDate: TODAY });
    expect(eur).toMatchObject({ rate: 1.1195, rateDate: '2026-10-27' });
  });

  it('starts each opening from the tender’s own rates', () => {
    const eur = rate('EUR', { rate: 1.1195, rateDate: '2026-10-27' });
    const [first] = startDraft([eur]);
    Object.assign(first!, rateEdit(first!, 9, eur, TODAY));
    expect(startDraft([eur])[0]).toEqual({
      currencyId: 'cur-EUR',
      rate: 1.1195,
      rateDate: '2026-10-27',
      dateSet: false,
    });
  });
});

describe('OMS-REG-PRCM-EVL-01.22 a new currency leaves the rates not confirmed', () => {
  it('reads "Not confirmed yet" while the tender has no confirmation', () => {
    expect(confirmedText(null)).toBe(
      'Not confirmed yet. Check the rates before prices are shown.'
    );
  });
});
