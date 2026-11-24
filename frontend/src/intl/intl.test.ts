import { describe, expect, it } from 'vitest';
import {
  t,
  tAround,
  tPlural,
  setLocale,
  setCustomStrings,
  setDictionaries,
  setWordingContext,
} from './intl';
import commonEn from './locales/en/common.json';
import commonAr from './locales/ar/common.json';
import commonFr from './locales/fr/common.json';
import commonFrDj from './locales/fr-DJ/common.json';

// Seed the dictionaries signal directly (the loading pipeline is tested
// separately) so we exercise the translator + plural selection
// deterministically.
setDictionaries({
  en: commonEn,
  ar: commonAr,
  fr: commonFr,
  'fr-DJ': commonFrDj,
});

describe('t', () => {
  it('translates a key in the active locale', () => {
    setLocale('en');
    expect(t('button.login')).toBe('Log in');
    setLocale('ar');
    expect(t('button.login')).toBe('تسجيل الدخول');
  });

  it('falls back to the key when missing', () => {
    setLocale('en');
    // 'language.name' exists; a made-up key returns itself.
    expect(t('does.not.exist' as never)).toBe('does.not.exist');
  });

  it('falls back to the English string for a key missing from the active locale', () => {
    // 'label.expiry-date' exists in the English catalog but not the Arabic
    // one; under Arabic it must resolve to the English string, not leak the
    // raw key (spec/i18n → translating text, OMS-REG-I18N-01.2).
    expect((commonAr as Record<string, string>)['label.expiry-date']).toBe(
      undefined
    );
    setLocale('ar');
    expect(t('label.expiry-date')).toBe(commonEn['label.expiry-date']);
  });

  it('still falls back to the raw key when absent from every locale', () => {
    // English is the base; a key missing there too stays visible as itself.
    setLocale('ar');
    expect(t('does.not.exist' as never)).toBe('does.not.exist');
  });

  it('resolves a regional variant through its base locale, then English', () => {
    // fr-DJ is a thin overlay on fr: it restates `app.login`, leaves
    // `app.loading` to French, and a key in neither resolves to English rather
    // than the raw key (spec/i18n → translating text, OMS-REG-I18N-01.23/.24).
    // That last hop is seeded rather than read off a real key: the French
    // catalog now covers every English one, so no shipped key has the gap it
    // needs.
    setDictionaries(previous => ({
      ...previous,
      en: { ...commonEn, 'probe.english-only': 'English only' },
    }));
    setLocale('fr-DJ');
    expect(t('app.login')).toBe(commonFrDj['app.login']);
    expect(t('app.login')).not.toBe(commonFr['app.login']);
    expect((commonFrDj as Record<string, string>)['app.loading']).toBe(
      undefined
    );
    expect(t('app.loading')).toBe(commonFr['app.loading']);
    expect(t('probe.english-only' as never)).toBe('English only');
  });

  it('interpolates an already-translated string into {{ tokens }}', () => {
    setLocale('en');
    // messages.confirm-status-as = "Confirm status as {{status}}?" — the
    // caller resolves the status label with t() before passing it in.
    expect(
      t('messages.confirm-status-as', { status: t('status.finalised') })
    ).toBe('Confirm status as Finalised?');
  });
});

describe('tPlural', () => {
  it('selects English one/other and interpolates count', () => {
    setLocale('en');
    expect(tPlural('error.failed-attempts', 1)).toBe('1 failed attempt');
    expect(tPlural('error.failed-attempts', 3)).toBe('3 failed attempts');
  });

  it('selects Arabic plural categories', () => {
    setLocale('ar');
    // zero / one / two are fixed strings; few interpolates the count.
    expect(tPlural('error.failed-attempts', 0)).toBe('لا محاولات فاشلة');
    expect(tPlural('error.failed-attempts', 3)).toContain('محاولات فاشلة');
  });

  it('renders both forms of the combobox truncation notice', () => {
    // The Combobox's capped-list row. Its singular form only appears at
    // EXACTLY one withheld match, so it is easy to ship malformed and never
    // see; a wrong key name would render as the key itself.
    setLocale('en');
    expect(tPlural('control.search.more-matches', 1)).toBe(
      '1 more match — keep typing to narrow the list'
    );
    expect(tPlural('control.search.more-matches', 4900)).toBe(
      '4900 more matches — keep typing to narrow the list'
    );
  });
});

// i18next-style context: a key's `<key>_<context>` string replaces it while the
// screen names that context (a tender run as an RFT says "bid").
describe('wording context', () => {
  const seed = () =>
    setDictionaries({
      en: {
        'x.quote': 'Quote',
        'x.quote_bid': 'Bid',
        'x.only': 'Only quotes',
        'x.n_one': '1 quote',
        'x.n_other': '{{count}} quotes',
        'x.n_bid_one': '1 bid',
        'x.n_bid_other': '{{count}} bids',
      },
      fr: { 'x.quote': 'Offre', 'x.n_one': '{{count}} offre' },
    } as never);

  it('reads the variant under its context, and the key without one', () => {
    seed();
    setLocale('en');
    try {
      expect(t('x.quote' as never)).toBe('Quote');
      setWordingContext('bid');
      expect(t('x.quote' as never)).toBe('Bid');
      expect(t('x.only' as never)).toBe('Only quotes');
      expect(tPlural('x.n' as never, 1)).toBe('1 bid');
      expect(tPlural('x.n' as never, 3)).toBe('3 bids');
    } finally {
      setWordingContext(undefined);
    }
    expect(t('x.quote' as never)).toBe('Quote');
  });

  it('keeps a language in its own words while it lacks the variant', () => {
    seed();
    setLocale('fr');
    setWordingContext('bid');
    try {
      expect(t('x.quote' as never)).toBe('Offre');
      expect(tPlural('x.n' as never, 1)).toBe('1 offre');
      // A key the language has no string for at all falls back to English,
      // its variant included.
      expect(tPlural('x.n' as never, 3)).toBe('3 bids');
    } finally {
      restore();
    }
  });

  it("reads a regional variant's base catalogue, variant included", () => {
    setDictionaries({
      en: { 'x.quote': 'Quote', 'x.quote_bid': 'Bid', 'x.only': 'Only' },
      fr: { 'x.quote': 'Devis', 'x.quote_bid': 'Offre', 'x.only': 'Seul' },
      // fr-DJ restates only what it changes.
      'fr-DJ': { 'x.only': 'Uniquement' },
    } as never);
    setLocale('fr-DJ');
    setWordingContext('bid');
    try {
      // The base's variant, not the English one.
      expect(t('x.quote' as never)).toBe('Offre');
      expect(t('x.only' as never)).toBe('Uniquement');
      // A base without the variant keeps the base's own word.
      setDictionaries({
        en: { 'x.quote': 'Quote', 'x.quote_bid': 'Bid' },
        fr: { 'x.quote': 'Devis' },
        'fr-DJ': {},
      } as never);
      expect(t('x.quote' as never)).toBe('Devis');
    } finally {
      restore();
    }
  });

  it("keeps a site's own wording for the key over the bundled variant", () => {
    // loadDictionary merges a site's custom translations over the bundled
    // catalogue, and keeps them apart as well.
    setDictionaries({
      en: {
        'x.quote': 'Closing date',
        'x.quote_bid': 'Bid deadline',
        'x.other': 'Quote',
        'x.other_bid': 'Bid',
        'x.both': 'Our quote',
        'x.both_bid': 'Our bid',
      },
    } as never);
    setCustomStrings({
      en: {
        'x.quote': 'Closing date',
        'x.both': 'Our quote',
        'x.both_bid': 'Our bid',
      },
    });
    setLocale('en');
    setWordingContext('bid');
    try {
      // The site changed the key but not its variant: its wording stays.
      expect(t('x.quote' as never)).toBe('Closing date');
      // A key the site didn't change still follows the context.
      expect(t('x.other' as never)).toBe('Bid');
      // The site changed both: its variant is read.
      expect(t('x.both' as never)).toBe('Our bid');
    } finally {
      restore();
    }
  });
});

const restore = () => {
  setWordingContext(undefined);
  setLocale('en');
  setCustomStrings({});
  setDictionaries({
    en: commonEn,
    ar: commonAr,
    fr: commonFr,
    'fr-DJ': commonFrDj,
  });
};

describe('tAround', () => {
  it("splits a sentence around a token, in the language's word order", () => {
    setDictionaries({
      en: { 'x.needed': 'Needed before you confirm: {{missing}}.' },
      fr: { 'x.needed': 'Requis avant de confirmer : {{missing}}.' },
      ar: { 'x.needed': 'مطلوب قبل التأكيد: {{missing}}.' },
    } as never);
    try {
      setLocale('en');
      expect(tAround('x.needed' as never, 'missing')).toEqual([
        'Needed before you confirm: ',
        '.',
      ]);
      setLocale('fr');
      expect(tAround('x.needed' as never, 'missing')).toEqual([
        'Requis avant de confirmer : ',
        '.',
      ]);
      setLocale('ar');
      expect(tAround('x.needed' as never, 'missing')[0]).toBe(
        'مطلوب قبل التأكيد: '
      );
      // No such token: the whole sentence before.
      setLocale('en');
      expect(tAround('x.needed' as never, 'other')).toEqual([
        'Needed before you confirm: {{missing}}.',
        '',
      ]);
    } finally {
      restore();
    }
  });
});
