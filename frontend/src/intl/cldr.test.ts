import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DATE_FORMATS,
  NUMBER_UNITS,
  RELATIVE_UNITS,
  type CldrData,
  type DateFormatKey,
  type NumberOptions,
} from './cldrFormats';
import {
  CLDR_OVERRIDES,
  missingCldrOverrides,
  withoutCldrOverrides,
} from './cldrOverrides';
import { dateParts, unitsAgo } from './dateParts';
import { formatNumberWith } from './numberParts';
import { LOCALE_META, SUPPORTED_LOCALES } from './locales';

const BUNDLED: Record<string, CldrData> = Object.fromEntries(
  Object.entries(
    import.meta.glob<CldrData>('./cldr-data/*.json', {
      eager: true,
      import: 'default',
    })
  ).map(([path, data]) => [
    path.slice('./cldr-data/'.length, -'.json'.length),
    data,
  ])
);

describe('the bundled data covers every language', () => {
  it.each(SUPPORTED_LOCALES)('%s', locale => {
    expect(Object.keys(BUNDLED)).toContain(LOCALE_META[locale].cldr);
  });

  // One CLDR across the languages: a file regenerated on its own on another
  // Node would write its dates by different rules from the rest.
  it('all from one CLDR version', () => {
    expect(new Set(Object.values(BUNDLED).map(d => d.cldr)).size).toBe(1);
  });
});

/*
 * Where CLDR has no form of its own for a language, ICU falls back to its
 * root data, which is English: Pashto's date-picker weekdays read
 * `S M T W T F S` and its hours `h` (#3154). cldrOverrides.ts fills those
 * gaps; these hold the data to them.
 */
describe('the bundled data has no English in a language that isn’t written in Latin', () => {
  // The words a reader sees, leaving out currency symbols (`$`, `Kz`, which
  // are the same in every language) and the `{n}`/`{c}` placeholders.
  const words = (node: unknown, path = ''): [string, string][] => {
    if (typeof node === 'string') return [[path, node]];
    if (!node || typeof node !== 'object') return [];
    return Object.entries(node).flatMap(([key, value]) =>
      ['currencies', 'currencyExceptions', 'type', 'width', 'cycle'].includes(
        key
      )
        ? []
        : words(value, `${path}.${key}`)
    );
  };
  const notLatin = Object.keys(BUNDLED).filter(
    tag => new Intl.Locale(tag).maximize().script !== 'Latn'
  );

  it('covers every bundled language not written in Latin', () => {
    expect(notLatin.sort()).toEqual([
      'ar-u-nu-arab',
      'fa-AF',
      'lo',
      'ps',
      'ru',
    ]);
  });

  it.each(notLatin)('%s', tag => {
    const english = words(BUNDLED[tag]).filter(([, value]) =>
      /[A-Za-z]/.test(value.replace(/\{[nc]\}|°C/g, ''))
    );
    expect(english).toEqual([]);
  });

  // A file regenerated without the overrides, or edited by hand over one,
  // would put CLDR's gap back.
  it.each(Object.keys(CLDR_OVERRIDES))('%s carries its overrides', tag => {
    expect(missingCldrOverrides(tag, BUNDLED[tag])).toEqual([]);
  });
});

describe('loadCldrData', () => {
  afterEach(() => vi.resetModules());

  // A language's data arrives with its dictionary; until then English
  // stands in, rather than nothing.
  it('formats from English until the language has loaded, then from its own', async () => {
    vi.resetModules();
    const fresh = await import('./cldr');
    expect(fresh.cldrData('lo')).toEqual(BUNDLED['en-GB']);
    await fresh.loadCldrData('lo');
    expect(fresh.cldrData('lo')).toEqual(BUNDLED.lo);
  });

  // A network blip at startup can fail the language's data while its
  // dictionary loads from the cache: French text, English separators, and a
  // number field reading "1,5" as 15. Reading the data again later retries.
  it('tries a failed load again, so a number field gets the language’s separators', async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'] });
    let attempts = 0;
    vi.doMock('./cldr-data/fr.json', () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return { default: BUNDLED.fr };
    });
    try {
      const fresh = await import('./cldr');
      const { getNumberSymbols } = await import('./formatNumber');
      await fresh.loadCldrData('fr');
      expect(getNumberSymbols('fr').decimal).toBe('.'); // English stands in

      vi.setSystemTime(Date.now() + 31_000);
      fresh.cldrData('fr'); // a screen reads it again
      await vi.waitFor(() => expect(getNumberSymbols('fr').decimal).toBe(','));
      expect(attempts).toBe(2);
    } finally {
      vi.doUnmock('./cldr-data/fr.json');
      vi.useRealTimers();
    }
  });
});

/*
 * The renderer against CLDR: `pnpm test:cldr`, after changing dateParts.ts
 * or numberParts.ts, or regenerating the data. Not part of the normal run.
 *
 * The renderer is the app's own code turning the bundled data into text —
 * grouping thousands, placing a currency symbol, choosing a plural form — so
 * it must write exactly what CLDR does (OMS-REG-I18N-01.38). Node carries
 * full ICU, so its Intl is the reference, but only a Node carrying the CLDR
 * the data came from: CI's Node moves on by itself, which is why this waits
 * to be asked for.
 *
 * Where cldrOverrides.ts changes a language's data on purpose, CLDR's own
 * value goes back in first, so this checks the renderer against CLDR rather
 * than against the override.
 */
const CHECK = process.env.CLDR_CHECK === '1';
const LATIN = '0123456789';
const text = (parts: { value: string }[]) => parts.map(p => p.value).join('');

describe.skipIf(!CHECK)('the renderer against CLDR', () => {
  it('runs on a Node carrying the CLDR the data came from', () => {
    const generatedFrom = BUNDLED['en-GB'].cldr;
    expect(
      process.versions.cldr,
      `The data is CLDR ${generatedFrom}. Use a Node that carries it, or ` +
        'move the data on with `node scripts/generate-cldr-data.mjs`.'
    ).toBe(generatedFrom);
  });
});

// Every month and weekday, both halves of the day, single- and double-digit
// days, hours and minutes, and years either side of 2000.
const DATES = [
  ...Array.from(
    { length: 12 },
    (_, m) => new Date(2026, m, 1 + m * 2, m * 2, m * 5)
  ),
  ...Array.from({ length: 7 }, (_, d) => new Date(2026, 10, 1 + d, 12 + d, 59)),
  new Date(1999, 11, 31, 23, 59),
  new Date(2001, 0, 1, 0, 0),
  new Date(2000, 1, 29, 12, 0),
];

describe.skipIf(!CHECK).each(Object.keys(BUNDLED))('dates in %s', tag => {
  const data = withoutCldrOverrides(tag, BUNDLED[tag]);

  it.each(Object.keys(DATE_FORMATS) as DateFormatKey[])(
    'writes %s as CLDR does',
    key => {
      const options = { ...DATE_FORMATS[key], calendar: 'gregory' } as const;
      const native = new Intl.DateTimeFormat(tag, options);
      const latin = new Intl.DateTimeFormat(tag, {
        ...options,
        numberingSystem: 'latn',
      });
      for (const date of DATES) {
        expect(text(dateParts(data, key, date)), date.toString()).toBe(
          native.format(date)
        );
        expect(text(dateParts(data, key, date, LATIN)), date.toString()).toBe(
          latin.format(date)
        );
      }
    }
  );

  it('counts minutes and hours ago as CLDR does', () => {
    const ago = new Intl.RelativeTimeFormat(tag, { style: 'narrow' });
    for (const unit of RELATIVE_UNITS)
      for (let n = 1; n < 60; n++)
        expect(unitsAgo(data, tag, n, unit)).toBe(ago.format(-n, unit));
  });

  it('says "yesterday" as CLDR does', () => {
    expect(data.dates.yesterday).toBe(
      new Intl.RelativeTimeFormat(tag, {
        style: 'narrow',
        numeric: 'auto',
      }).format(-1, 'day')
    );
  });
});

const VALUES = [
  0, -0, 1, -1, 0.5, -0.004, 1.5, 2, 3, 5, 11, 21, 22, 100, 999, 1000, -1000,
  1234.5, 9999.99, 12345.678, -12345.678, 123456.789, 1234567.891, 99999999.5,
  0.0001, 1e15,
];

const PLAIN: NumberOptions[] = [
  {},
  { maximumFractionDigits: 0 },
  { maximumFractionDigits: 2 },
  { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  { minimumFractionDigits: 3, maximumFractionDigits: 10 },
  { useGrouping: false },
  { useGrouping: true },
  { style: 'percent' },
  { style: 'percent', maximumFractionDigits: 1 },
  ...NUMBER_UNITS.flatMap(unit => [
    { style: 'unit', unit, unitDisplay: 'short' } as const,
    {
      style: 'unit',
      unit,
      unitDisplay: 'short',
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    } as const,
  ]),
];

describe.skipIf(!CHECK).each(Object.keys(BUNDLED))('numbers in %s', tag => {
  const data = withoutCldrOverrides(tag, BUNDLED[tag]);

  const check = (options: NumberOptions, values: number[]) => {
    const native = new Intl.NumberFormat(tag, options);
    const latin = new Intl.NumberFormat(tag, {
      ...options,
      numberingSystem: 'latn',
    });
    for (const value of values) {
      const label = `${value} ${JSON.stringify(options)}`;
      expect(formatNumberWith(data, tag, value, options), label).toBe(
        native.format(value)
      );
      expect(
        formatNumberWith(data, tag, value, {
          ...options,
          numberingSystem: 'latn',
        }),
        label
      ).toBe(latin.format(value));
    }
  };

  it('writes a number, a percentage and a measure as CLDR does', () => {
    for (const options of PLAIN) check(options, VALUES);
  });

  it('writes every currency, by its symbol or its code, as CLDR does', () => {
    for (const currency of Intl.supportedValuesOf('currency'))
      for (const currencyDisplay of ['narrowSymbol', 'code'] as const)
        check(
          { style: 'currency', currency, currencyDisplay },
          [1234.5, -1234.5, 0]
        );
    check(
      {
        style: 'currency',
        currency: 'USD',
        currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      },
      VALUES
    );
  });
});
