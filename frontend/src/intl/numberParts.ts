/*
 * Numbers written from a language's bundled CLDR data (cldr.ts): its digits,
 * separators, grouping, signs, and the text around a percentage, an amount of
 * money or a measure. Pure: the data comes in, so a test can render a
 * language from its file and compare the result with Node's Intl.
 *
 * The arithmetic — rounding, and how many decimals a style or a currency
 * shows by default — is the browser's US English formatter, in Latin digits
 * and ungrouped. That is the one locale every browser carries, and none of its
 * own text reaches the screen.
 */
import type {
  CldrData,
  NumberData,
  NumberUnit,
  NumberOptions,
  SignedTemplate,
} from './cldrFormats';
import { pluralOf } from './dateParts';

const LATIN = '0123456789';

const arithmetic = new Map<string, Intl.NumberFormat>();

/** The US English formatter for `options`, ungrouped: the rounding only. */
const arithmeticFor = (options: NumberOptions): Intl.NumberFormat => {
  // Constructing one is expensive (2.24s of a 30s blocked frame on a tablet,
  // ~5,000 calls in one dropdown, 2026-08-04), so one per option shape: keyed
  // on the options sorted by name, an `undefined` one dropped as Intl would.
  const key = Object.entries(options)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${name}=${String(value)}`)
    .join('|');
  let format = arithmetic.get(key);
  if (!format) {
    format = new Intl.NumberFormat('en-US', {
      ...options,
      // The code, not a symbol: only the digits are read back.
      ...(options.style === 'currency' ? { currencyDisplay: 'code' } : {}),
      useGrouping: false,
      numberingSystem: 'latn',
    });
    arithmetic.set(key, format);
  }
  return format;
};

/** How many decimals a currency is written with (ISO 4217's minor units). */
const minorUnits = new Map<string, number>();

/**
 * How many decimals a currency is written with (ISO 4217's minor units): a
 * fact of the currency, whatever the language. 2 for a code Intl doesn't
 * accept.
 */
export const currencyDecimals = (code: string): number => {
  let decimals = minorUnits.get(code);
  if (decimals === undefined) {
    try {
      decimals =
        arithmeticFor({ style: 'currency', currency: code }).resolvedOptions()
          .maximumFractionDigits ?? 2;
    } catch {
      decimals = 2; // not a well-formed ISO code (Intl throws RangeError)
    }
    minorUnits.set(code, decimals);
  }
  return decimals;
};

/** `integer` grouped as the locale groups it. */
const grouped = (
  integer: string,
  data: Pick<NumberData, 'grouping' | 'minimumGroupingDigits'>,
  useGrouping: boolean | undefined
): string[] => {
  if (useGrouping === false) return [integer];
  const [primary, secondary] = data.grouping;
  const minimum = useGrouping === true ? 1 : data.minimumGroupingDigits;
  if (integer.length < primary + minimum) return [integer];
  const groups = [integer.slice(-primary)];
  let rest = integer.slice(0, -primary);
  while (rest.length > secondary) {
    groups.unshift(rest.slice(-secondary));
    rest = rest.slice(0, -secondary);
  }
  if (rest) groups.unshift(rest);
  return groups;
};

/** The symbol a currency is written with in a language. */
export const currencySymbol = (
  data: CldrData,
  code: string,
  display: 'narrowSymbol' | 'code' = 'narrowSymbol'
): string =>
  display === 'code' ? code : (data.numbers.currencies[code] ?? code);

/**
 * The template an amount of money takes: CLDR spaces a symbol from the
 * number only when the character beside the number is a letter ("XOF 1,235"
 * but "$1,234.50").
 */
export const currencyTemplate = (
  numbers: Pick<NumberData, 'currency' | 'currencyExceptions'>,
  symbol: string
): SignedTemplate => {
  const exception = numbers.currencyExceptions[symbol];
  if (exception) return exception;
  const { positive } = numbers.currency.symbol;
  const before = positive.indexOf('{c}') < positive.indexOf('{n}');
  const beside = before ? symbol.at(-1) : symbol.at(0);
  return /[\p{S}\p{Z}]/u.test(beside ?? '')
    ? numbers.currency.symbol
    : numbers.currency.letters;
};

/**
 * A number in one of the app's forms, as `language` writes it — in Latin
 * digits, with the signs and separators that go with them, when the options
 * ask for `numberingSystem: 'latn'`.
 */
export const formatNumberWith = (
  data: CldrData,
  language: string,
  value: number,
  options: NumberOptions = {}
): string => {
  if (!Number.isFinite(value)) return arithmeticFor(options).format(value);

  const parts = arithmeticFor(options).formatToParts(value);
  const negative = parts.some(p => p.type === 'minusSign');
  const integer = parts
    .filter(p => p.type === 'integer')
    .map(p => p.value)
    .join('');
  const fraction = parts.find(p => p.type === 'fraction')?.value ?? '';

  const latin = options.numberingSystem === 'latn';
  const numbers = (latin && data.latinNumbers) || data.numbers;
  const digits = latin ? LATIN : data.digits;
  // Digit by digit: a long integer is past what a Number holds exactly.
  const write = (s: string) => s.replace(/[0-9]/g, d => digits[Number(d)]);
  const text =
    grouped(integer, numbers, options.useGrouping)
      .map(write)
      .join(numbers.group) +
    (fraction ? numbers.decimal + write(fraction) : '');

  let template: SignedTemplate;
  let symbol = '';
  switch (options.style) {
    case 'percent':
      template = numbers.percent;
      break;
    case 'currency':
      symbol = currencySymbol(data, options.currency, options.currencyDisplay);
      template = currencyTemplate(numbers, symbol);
      break;
    case 'unit': {
      // The category of the number as written, trailing zeros and all: "1.0
      // days" isn't "1 day".
      const category = pluralOf(
        language,
        Number(`${integer}.${fraction || 0}`),
        {
          minimumFractionDigits: fraction.length,
          maximumFractionDigits: fraction.length,
        }
      );
      // A unit the data doesn't carry (a plugin built against the wider
      // Intl options) shows as the bare number rather than breaking.
      const byPlural: CldrData['numbers']['units'][NumberUnit] =
        numbers.units[options.unit] ?? {};
      template = byPlural[category] ?? byPlural.other ?? numbers.plain;
      break;
    }
    default:
      template = numbers.plain;
  }
  return (negative ? template.negative : template.positive).replace(
    /\{([nc])\}/g,
    (_, slot) => (slot === 'n' ? text : symbol)
  );
};
