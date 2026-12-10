/*
 * Dates, times and "how long ago" written from a language's bundled CLDR
 * patterns (cldr.ts). Pure: the data comes in, so a test can render a
 * language from its file and compare the result with Node's Intl.
 */
import { writeNumber } from './cldr';
import type { CldrData, DateFormatKey, RelativeUnit } from './cldrFormats';

export type DatePart = { type: string; value: string };

/**
 * A date as CLDR writes it in one of the app's forms, in parts, in `digits`
 * (the language's own, or Latin for a value bound for a file).
 */
export const dateParts = (
  data: CldrData,
  key: DateFormatKey,
  date: Date,
  digits = data.digits
): DatePart[] =>
  data.dates.formats[key].map(part => {
    const pad = (n: number, width?: 'numeric' | '2-digit') =>
      writeNumber(n, digits, width === '2-digit' ? 2 : 1);
    switch (part.type) {
      case 'literal':
        return part;
      case 'day':
        return { type: 'day', value: pad(date.getDate(), part.width) };
      case 'month':
        return {
          type: 'month',
          value: part.names
            ? part.names[date.getMonth()]
            : pad(date.getMonth() + 1, part.width),
        };
      case 'year':
        return {
          type: 'year',
          value:
            part.width === '2-digit'
              ? pad(date.getFullYear() % 100, '2-digit')
              : pad(date.getFullYear()),
        };
      case 'hour': {
        const h = date.getHours();
        return {
          type: 'hour',
          value: pad(part.cycle === 'h12' ? h % 12 || 12 : h, part.width),
        };
      }
      case 'minute':
        return { type: 'minute', value: pad(date.getMinutes(), part.width) };
      case 'dayPeriod':
        return {
          type: 'dayPeriod',
          value: part.names[date.getHours() < 12 ? 0 : 1],
        };
      case 'weekday':
        return { type: 'weekday', value: part.names[date.getDay()] };
    }
  });

const pluralRules = new Map<string, Intl.PluralRules>();

/**
 * The plural category of `n` in a language. The one thing still asked of the
 * browser: every browser carries plural rules, even for the languages it has
 * no other data for (desktop Chrome has Lao's).
 */
export const pluralOf = (
  language: string,
  n: number,
  options?: Intl.PluralRulesOptions
): Intl.LDMLPluralRule => {
  const key = `${language}|${options?.minimumFractionDigits}|${options?.maximumFractionDigits}`;
  let rules = pluralRules.get(key);
  if (!rules) {
    rules = new Intl.PluralRules(language, options);
    pluralRules.set(key, rules);
  }
  return rules.select(n);
};

/** "n units ago" in the narrow style, n > 0 */
export const unitsAgo = (
  data: CldrData,
  language: string,
  n: number,
  unit: RelativeUnit
): string => {
  const templates = data.dates.relative[unit];
  const template = templates[pluralOf(language, n)] ??
    templates.other ?? ['', ''];
  return template.length === 1
    ? template[0]
    : `${template[0]}${writeNumber(n, data.digits)}${template[1]}`;
};
