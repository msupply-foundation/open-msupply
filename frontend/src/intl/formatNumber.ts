import type { SupportedLocale } from './locales';
import { locale } from './intl';
import { MAX_FRACTION_DIGITS } from './decimalPlaces';
import { cldrData, cldrTag } from './cldr';
import type { NumberOptions } from './cldrFormats';
import { formatNumberWith } from './numberParts';

export { MAX_FRACTION_DIGITS };
export type { NumberOptions };

/**
 * Number formatting bound to the current locale (reactive). Returns plain
 * functions rather than a hook object, matching the app's direct-call style;
 * read `locale()` inside each so callers used within an effect stay reactive.
 *
 * Written from the language's bundled CLDR data (cldr.ts), not the browser's:
 * desktop Chrome has no Lao number data and would write Lao staff `1,234.5`
 * where their tablets write `1.234,5`.
 *
 * A plain formatter: it shows what it is given (float dust capped at
 * MAX_FRACTION_DIGITS) and appends nothing. Display rounding to the configured
 * places, with the mark and hover reading, is numberDisplay's job — a figure
 * shown to a user goes through displayNumber / roundedText, not a bare call.
 */
export const formatNumber = (
  value: number | undefined | null,
  options?: NumberOptions & { locale?: SupportedLocale }
): string => {
  if (value === undefined || value === null) return '';
  const active = options?.locale ?? locale();
  const { locale: _ignored, ...rest } = options ?? {};
  // A currency's own minor units unless told otherwise; anything else at most
  // MAX_FRACTION_DIGITS, which caps float dust.
  const min = rest.minimumFractionDigits;
  const max =
    rest.maximumFractionDigits ??
    (rest.style === 'currency' ? undefined : MAX_FRACTION_DIGITS);

  return formatNumberWith(cldrData(active), cldrTag(active), value, {
    ...rest,
    minimumFractionDigits: min,
    // Intl throws if max < min; raise max to min when needed.
    maximumFractionDigits:
      min !== undefined && max !== undefined && max < min ? min : max,
  });
};

export const round = (value: number | undefined | null, dp = 0): string => {
  if (value === undefined || value === null) return '';
  return formatNumber(value, {
    maximumFractionDigits: Math.max(0, Math.min(dp, MAX_FRACTION_DIGITS)),
  });
};

/**
 * Round to `decimals` places and return a NUMBER — for arithmetic, where
 * `round` above returns a formatted string for display.
 *
 * Needed wherever a derived money figure is stored or compared rather than just
 * shown: binary floats make `1.56 - 2` land on 0.43999999999999995, and storing
 * that (or testing it for equality) is a defect the display layer hides.
 * `Math.round` is half-away-from-zero, matching the reference client's NumUtils.
 */
export const roundTo = (value: number, decimals: number): number => {
  const factor = 10 ** Math.max(0, Math.min(decimals, MAX_FRACTION_DIGITS));
  const rounded = Math.round(value * factor) / factor;
  // Normalise negative zero: rounding a tiny negative residue yields -0, which
  // stores as "-0" and formats as "-0.00".
  return rounded === 0 ? 0 : rounded;
};

/**
 * The characters a locale uses to write a number — what NumberField (and the
 * coming Currency field) needs to gate keystrokes and parse user text. From
 * the same CLDR data the numbers are written with, so what a field accepts is
 * what the cell beside it shows.
 */
export type NumberSymbols = {
  decimal: string;
  group: string;
  minusSign: string;
};

export const getNumberSymbols = (locale: SupportedLocale): NumberSymbols => {
  const { decimal, group, minusSign } = cldrData(locale).numbers;
  return { decimal, group, minusSign };
};

// Parse a locale-formatted number string back to a Number. Strips grouping
// separators, normalises the decimal char, converts non-Latin digits to Latin,
// and drops anything else. Returns NaN on empty input.
const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
// The extended (Eastern) set Dari and Pashto render — a different code block
// from the Arabic-Indic digits above, so both need converting.
const EXTENDED_ARABIC_INDIC = '۰۱۲۳۴۵۶۷۸۹';
/** Arabic-Indic and extended (Eastern) Arabic digits → Latin; the rest as is */
export const toLatinDigits = (s: string): string =>
  s
    .replace(/[٠-٩]/g, d => String(ARABIC_INDIC.indexOf(d)))
    .replace(/[۰-۹]/g, d => String(EXTENDED_ARABIC_INDIC.indexOf(d)));

export const parseNumber = (
  numberString: string,
  decimalChar = '.'
): number => {
  const negative = numberString.trimStart().startsWith('-') ? -1 : 1;
  const latin = toLatinDigits(numberString);
  // Where the locale's decimal separator isn't `.`, a `.` can only be a
  // grouping separator (Spanish and Portuguese group with it) — drop it before
  // normalising, or "1.234,5" parses as NaN.
  const grouped = decimalChar === '.' ? latin : latin.split('.').join('');
  const cleaned = grouped
    .replace(new RegExp(`\\${decimalChar}`, 'g'), '.')
    .replace(/[^\d.]/g, '');
  if (cleaned === '') return NaN;
  return Number(cleaned) * negative;
};
