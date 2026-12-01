/*
 * Every way the app writes a date, a time or a number for someone to read,
 * and the shape of the CLDR data it writes them from.
 *
 * The data is bundled, one file per language in ./cldr-data/, rather than
 * read from the browser's Intl: browsers don't carry the same CLDR. Desktop
 * Chromium (Chrome, Edge, the Electron shell) has none for Lao and no Chromium
 * has Pashto, so either asked of them comes back English (#2940); and where a
 * browser does have a language, its CLDR version decides the details ("Sep"
 * or "Sept", which space a Russian date uses), so a site's tablets and its
 * laptops would disagree. Bundled, every device writes the same thing, and
 * the unit tests check exactly what users see.
 *
 * Dependency-free on purpose: scripts/generate-cldr-data.mjs imports this file
 * directly (Node strips the types) and writes the data from Node's full ICU
 * for exactly these forms. cldr.test.ts renders every form from the data and
 * from Node's Intl and fails if they differ, so adding a form here, or a Node
 * upgrade that moves CLDR on, means running the generator again.
 */

/*
 * The date forms. A short date is the locale's own short pattern (its order
 * and separators), widened to a two-digit day and month and a four-digit year
 * when rendered — see formatDateTime.ts. Asking Intl for `day: '2-digit'`
 * directly isn't the same thing: for Afghan Persian it picks a month-first
 * pattern the locale never writes.
 */
export const DATE_FORMATS = {
  shortDate: { dateStyle: 'short' },
  shortTime: { timeStyle: 'short' },
  shortDateTime: { dateStyle: 'short', timeStyle: 'short' },
  /** "November 2026" */
  monthYear: { month: 'long', year: 'numeric' },
  /** "Nov 2026" */
  monthYearShort: { month: 'short', year: 'numeric' },
  /** "5 Nov" */
  dayMonth: { day: 'numeric', month: 'short' },
  /** "5/11", a chart axis */
  dayMonthNumeric: { day: 'numeric', month: 'numeric' },
  /** "November", standing alone (a date picker's heading) */
  month: { month: 'long' },
  /** "Nov", standing alone (a chart axis, a month grid) */
  monthShort: { month: 'short' },
  /** "Thursday", a date picker's column header for a screen reader */
  weekday: { weekday: 'long' },
  /** "T", a date picker's column header */
  weekdayNarrow: { weekday: 'narrow' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type DateFormatKey = keyof typeof DATE_FORMATS;

/** The relative-time units "how long ago" counts in. */
export const RELATIVE_UNITS = ['minute', 'hour'] as const;
export type RelativeUnit = (typeof RELATIVE_UNITS)[number];

/** The measure units a number is written with, in their short form. */
export const NUMBER_UNITS = ['celsius', 'day', 'hour', 'minute'] as const;
export type NumberUnit = (typeof NUMBER_UNITS)[number];

/*
 * The number forms are the options formatNumber takes: a plain number, a
 * percentage, an amount of money with its symbol or ISO code, or a measure in
 * one of NUMBER_UNITS — each at any number of decimals, grouped or not.
 */
type NumberBase = {
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  /** Latin digits, for a file or a printed label, whatever the language */
  numberingSystem?: 'latn';
  /**
   * `false` never groups; `true` groups from 1,000 even where the locale
   * waits for 10,000
   */
  useGrouping?: boolean;
};
export type NumberOptions = NumberBase &
  (
    | { style?: 'decimal' }
    | { style: 'percent' }
    | {
        style: 'currency';
        currency: string;
        /** The narrow symbol ("$", not "US$") unless the code is asked for */
        currencyDisplay?: 'narrowSymbol' | 'code';
      }
    | { style: 'unit'; unit: NumberUnit; unitDisplay?: 'short' }
  );

// ── The data ─────────────────────────────────────────────────────────────────

export type DatePatternPart =
  | { type: 'literal'; value: string }
  | { type: 'day' | 'minute'; width: 'numeric' | '2-digit' }
  | { type: 'year'; width: 'numeric' | '2-digit' }
  | { type: 'hour'; width: 'numeric' | '2-digit'; cycle: 'h12' | 'h23' }
  /** Numeric when `width` is set, otherwise named from `names` (Jan–Dec) */
  | { type: 'month'; width?: 'numeric' | '2-digit'; names?: string[] }
  /** `names` from Sunday, as `Date.getDay()` counts */
  | { type: 'weekday'; names: string[] }
  /** `names` is [am, pm] */
  | { type: 'dayPeriod'; names: [string, string] };

/** Text around a number: `{n}` is the number, `{c}` a currency's symbol */
export type SignedTemplate = { positive: string; negative: string };

type ByPlural<T> = Partial<Record<Intl.LDMLPluralRule, T>>;

export type CldrData = {
  /** The CLDR version it was generated from (Node's `process.versions.cldr`) */
  cldr: string;
  /** The locale's ten digits, 0–9 */
  digits: string;
  dates: {
    formats: Record<DateFormatKey, DatePatternPart[]>;
    /**
     * Narrow "n units ago": [before, after] the number, or the words alone
     * where the language says the count without one (Arabic "a minute ago")
     */
    relative: Record<RelativeUnit, ByPlural<[string, string] | [string]>>;
    /** The narrow "yesterday" */
    yesterday: string;
  };
  numbers: NumberData;
  /** The numbers in Latin digits, where the language's own aren't */
  latinNumbers?: Omit<NumberData, 'currencies'>;
};

export type NumberData = {
  decimal: string;
  group: string;
  minusSign: string;
  /** Group sizes from the decimal point: the first, then every one after */
  grouping: [number, number];
  /** Integer digits before grouping starts, unless `useGrouping: true` */
  minimumGroupingDigits: number;
  plain: SignedTemplate;
  percent: SignedTemplate;
  /**
   * By the character of the symbol beside the number: a symbol ("$") sits
   * against it, letters ("XOF") get a space.
   */
  currency: { symbol: SignedTemplate; letters: SignedTemplate };
  /** By symbol, where CLDR writes one otherwise than its character says */
  currencyExceptions: Record<string, SignedTemplate>;
  /** Each currency's narrow symbol, where it isn't the ISO code */
  currencies: Record<string, string>;
  units: Record<NumberUnit, ByPlural<SignedTemplate>>;
};
