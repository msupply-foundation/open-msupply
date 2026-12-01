import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DATE_FORMATS,
  NUMBER_UNITS,
  RELATIVE_UNITS,
  type CldrData,
  type DateFormatKey,
  type NumberOptions,
} from './cldrFormats';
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

const LATIN = '0123456789';

/*
 * Node is the reference only when it carries the CLDR the data was generated
 * from. A Node with newer CLDR (a minor Node upgrade can bring one) would fail
 * every PR with no code changed, so the comparison waits for the data to be
 * regenerated on that Node, and says so.
 */
const GENERATED_FROM = new Set(Object.values(BUNDLED).map(d => d.cldr));
const SAME_CLDR =
  GENERATED_FROM.size === 1 && GENERATED_FROM.has(process.versions.cldr ?? '');
if (!SAME_CLDR)
  console.warn(
    `cldr.test.ts: the bundled data is CLDR ${[...GENERATED_FROM].join(', ')} ` +
      `and this Node carries CLDR ${process.versions.cldr}, so the data isn't ` +
      'checked against it. Run `node scripts/generate-cldr-data.mjs` to ' +
      'move the data to this CLDR.'
  );
const text = (parts: { value: string }[]) => parts.map(p => p.value).join('');

/*
 * The bundled data stands in for the browser's CLDR on every device, so it
 * must write exactly what CLDR does (OMS-REG-I18N-01.38). Node carries full
 * ICU, so it is the reference: data that drifts from it (a form added to
 * cldrFormats.ts, a Node upgrade that moves CLDR on) fails here until
 * scripts/generate-cldr-data.mjs is run again.
 */
describe('the bundled data covers every language', () => {
  it.each(SUPPORTED_LOCALES)('%s', locale => {
    expect(Object.keys(BUNDLED)).toContain(LOCALE_META[locale].cldr);
  });

  // One CLDR across the languages: a file regenerated on its own on another
  // Node would write its dates by different rules from the rest.
  it('all from one CLDR version', () => {
    expect(GENERATED_FROM.size).toBe(1);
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

describe.skipIf(!SAME_CLDR).each(Object.keys(BUNDLED))('dates in %s', tag => {
  const data = BUNDLED[tag];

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

const CURRENCIES = Intl.supportedValuesOf('currency');

describe.skipIf(!SAME_CLDR).each(Object.keys(BUNDLED))('numbers in %s', tag => {
  const data = BUNDLED[tag];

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
    for (const currency of CURRENCIES)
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
});
