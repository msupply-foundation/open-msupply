import { afterEach, describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import { type LocaleKey } from '@/intl';
import { setDictionaries, setLocale, setWordingContext, t } from '@/intl/intl';
import { sentLine } from './invitedSuppliers';
import { closesParts, HSH_STAGE_TEXT } from './routeChoice';
import { genericFileName, templateFileName } from './quoteTemplate';

// An RFT's Source tab says "bid" wherever an RFQ's says "quote"
// (kdd/wording-context): the tender page sets the `bid` context, and every
// Source string that says "quote" has a `_bid` variant. Read here against the
// real English catalogue.

const en = commonEn as Record<string, string>;
const QUOTE = /\bquot/i;

/** A plural key's form without its category, so `x_one` finds `x_bid_one`. */
const bidVariant = (key: string): string => {
  const plural = key.match(/^(.*)_(zero|one|two|few|many|other)$/);
  return plural ? `${plural[1]}_bid_${plural[2]}` : `${key}_bid`;
};

const onAnRft = <T>(read: () => T): T => {
  setDictionaries({ en: commonEn } as never);
  setLocale('en');
  setWordingContext('bid');
  return read();
};

afterEach(() => setWordingContext(undefined));

describe('OMS-REG-PRCM-10.11 an RFT tender’s Source tab says bid where an RFQ’s says quote', () => {
  it('gives every Source string that says quote a bid variant that does not', () => {
    const missing = Object.keys(en).filter(
      key =>
        key.startsWith('tender.sourcing.') &&
        !key.includes('_bid') &&
        QUOTE.test(en[key]!) &&
        (en[bidVariant(key)] === undefined || QUOTE.test(en[bidVariant(key)]!))
    );
    expect(missing).toEqual([]);
  });

  it('reads bid on the route cards, the HSH pages, the dates card and the sent line', () => {
    const keys: LocaleKey[] = [
      'tender.sourcing.route-hsh-short',
      'tender.sourcing.route-hsh-text',
      'tender.sourcing.route-yourself-short',
      'tender.sourcing.route-yourself-text',
      'tender.sourcing.dates-quotes-close',
      'tender.sourcing.dates-quotes-closed',
      'tender.sourcing.quotes-after-deadline',
      'tender.sourcing.quotes-before-deadline-refused',
      ...Object.values(HSH_STAGE_TEXT).flatMap(text => [
        text.heading,
        text.line,
      ]),
    ];
    const read = onAnRft(() => [
      ...keys.map(key => t(key, { datetime: '31/03/2027 17:00' })),
      sentLine('01/03/2027', '31/03/2027 17:00', false),
      Object.values(closesParts('31/03/2027 17:00', 3)).join(''),
    ]);
    for (const text of read) expect(text).not.toMatch(QUOTE);
    expect(read).toContain(
      'Sent on 01/03/2027 · Load bids after 31/03/2027 17:00'
    );
  });

  it('names both template downloads a bid template, as the server does', () => {
    const names = onAnRft(() => [
      genericFileName(42, false),
      genericFileName(42, true),
      templateFileName(42, 'MEDS', false),
    ]);
    expect(names).toEqual([
      '42 bid template.xlsx',
      '42 bid template DRAFT.xlsx',
      '42-MEDS bid template.xlsx',
    ]);
  });

  it('keeps quote on an RFQ', () => {
    setDictionaries({ en: commonEn } as never);
    setLocale('en');
    expect(genericFileName(42, false)).toBe('42 quote template.xlsx');
  });
});

describe('OMS-REG-PRCM-SRC-01.18 the dates card sets the closing date apart from its countdown', () => {
  it('splits the language’s own string around the date, keeping its brackets', () => {
    setDictionaries({ en: commonEn } as never);
    setLocale('en');
    expect(closesParts('18/12/2026 14:00', 51)).toEqual({
      before: '',
      datetime: '18/12/2026 14:00',
      after: ' (in 51 days)',
    });
    expect(closesParts('18/12/2026 14:00', 1).after).toBe(' (tomorrow)');
  });

  it('keeps a language’s order when it puts the countdown first', () => {
    setDictionaries({
      en: {
        ...commonEn,
        'tender.sourcing.dates-quotes-close-value':
          '({{countdown}}) {{datetime}}',
      },
    } as never);
    setLocale('en');
    expect(closesParts('18/12/2026 14:00', 51)).toEqual({
      before: '(in 51 days) ',
      datetime: '18/12/2026 14:00',
      after: '',
    });
    setDictionaries({ en: commonEn } as never);
  });

  it('keeps the date when a translation has lost it', () => {
    setDictionaries({
      en: {
        ...commonEn,
        'tender.sourcing.dates-quotes-close-value': '({{countdown}})',
      },
    } as never);
    setLocale('en');
    expect(closesParts('18/12/2026 14:00', 51)).toEqual({
      before: '',
      datetime: '18/12/2026 14:00',
      after: ' (in 51 days)',
    });
    setDictionaries({ en: commonEn } as never);
  });
});
