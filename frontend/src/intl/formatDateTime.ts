import {
  differenceInYears,
  differenceInMonths,
  differenceInDays,
  differenceInCalendarDays,
  addMonths,
} from 'date-fns';
import { locale, t, tPlural } from './intl';
import { calendarDateOrInstantToDate } from './calendarDate';
import { cldrData, cldrTag, writeNumber } from './cldr';
import { dateParts, unitsAgo, type DatePart } from './dateParts';
import type { DateFormatKey } from './cldrFormats';

/*
 * Every date and time a user reads is written here, in the app language, from
 * one source: the language's CLDR data, bundled with the app rather than read
 * from the browser (why: cldrFormats.ts). The forms are the named ones in
 * cldrFormats.ts rather than pattern strings, so each language writes them in
 * its own order, words and digits. date-fns is for date arithmetic only.
 *
 * Every formatter reads its value through `calendarDateOrInstantToDate`
 * (calendarDate.ts): a calendar date (`YYYY-MM-DD`, GraphQL NaiveDate) is the
 * LOCAL day it names, anything else is an instant. `new Date('2025-10-01')`
 * would read the day as UTC midnight — the previous evening west of Greenwich
 * — and show the day before (#1500). Ages of the very young notice the other
 * side too: a baby born today reads as a day old in New York, and in Auckland
 * the date of birth looks like the future and no age shows at all.
 *
 * Digits are the language's own, matching the numbers beside them (one CLDR
 * locale writes both, LOCALE_META.cldr): an Arabic row
 * reads `٤٠%` battery beside a `٠٦/٠٩/٢٠٢٦` date, not two scripts in one line.
 * A date bound for a FILE is the exception, in Latin digits (exportDate).
 */

const LATIN = '0123456789';

// Arabic writes its numeric dates with right-to-left marks between the
// fields; they belong on screen, but not in a file or a field's pattern.
const BIDI_MARKS = /[\u200e\u200f\u061c]/g;

const data = () => cldrData(locale());

const text = (parts: DatePart[]): string => parts.map(p => p.value).join('');

/*
 * A short date's day and month at two digits and its year at four, in the
 * locale's own order and separators: `05/11/2026`, `05.11.2026`,
 * `۲۰۲۶/۱۱/۰۵`. The locale's short pattern alone is sometimes narrower
 * (Spanish `5/11/26`), and a table column of dates reads best at one width.
 */
const widened = (parts: DatePart[], date: Date, digits: string): DatePart[] =>
  parts.map(part => {
    switch (part.type) {
      case 'day':
        return { ...part, value: writeNumber(date.getDate(), digits, 2) };
      case 'month':
        return { ...part, value: writeNumber(date.getMonth() + 1, digits, 2) };
      case 'year':
        return { ...part, value: writeNumber(date.getFullYear(), digits) };
      default:
        return part;
    }
  });

const render = (
  key: DateFormatKey,
  value: Date | string | number,
  latin = false
): string => {
  const date = calendarDateOrInstantToDate(value);
  const digits = latin ? LATIN : data().digits;
  const parts = dateParts(data(), key, date, digits);
  return key === 'shortDate' || key === 'shortDateTime'
    ? text(widened(parts, date, digits))
    : text(parts);
};

/** `05/11/2026` in English, the language's numeric short date */
export const localisedDate = (value: Date | string | number): string =>
  render('shortDate', value);

/** `14:07` in English, the language's short time */
export const localisedTime = (value: Date | string | number): string =>
  render('shortTime', value);

/** `05/11/2026, 14:07` in English */
export const localisedDateTime = (value: Date | string | number): string =>
  render('shortDateTime', value);

/** `November 2026` in English, `ພະຈິກ 2026` in Lao */
export const localisedMonthYear = (value: Date | string | number): string =>
  render('monthYear', value);

/** `Nov 2026` in English */
export const localisedMonthYearShort = (
  value: Date | string | number
): string => render('monthYearShort', value);

/** `5 Nov` in English */
export const localisedDayMonth = (value: Date | string | number): string =>
  render('dayMonth', value);

/** `05/11` in English: a chart axis, where the year is the chart's */
export const localisedDayMonthNumeric = (
  value: Date | string | number
): string => render('dayMonthNumeric', value);

/** `Nov` in English: a chart axis */
export const localisedMonthShort = (value: Date | string | number): string =>
  render('monthShort', value);

const monthNamesCache = new WeakMap<
  object,
  readonly { short: string; long: string }[]
>();

/**
 * The twelve month names, January first, as they stand alone (a date picker's
 * heading and month grid) — which isn't always how they read inside a date:
 * Russian names November `ноябрь` alone but `5 нояб.` in one.
 */
export const monthNames = (): readonly { short: string; long: string }[] => {
  // Read by date fields on every keystroke they parse; the names are a fact
  // of the language's data, so built once per language.
  let names = monthNamesCache.get(data());
  if (!names) {
    names = Array.from({ length: 12 }, (_, i) => {
      const first = new Date(2000, i, 1);
      return {
        short: render('monthShort', first),
        long: render('month', first),
      };
    });
    monthNamesCache.set(data(), names);
  }
  return names;
};

/** A date's weekday: `Thursday` (`long`) or `T` (`narrow`) in English */
export const weekdayName = (date: Date, width: 'long' | 'narrow'): string =>
  render(width === 'long' ? 'weekday' : 'weekdayNarrow', date);

/**
 * A timestamp in UTC, for a field that is LABELLED as UTC — an export column,
 * a machine-read log line. Never for a date a user reads as "when this
 * happened": that is their own day, and {@link localisedDateTime} is what says
 * so. The format is fixed (`YYYY-MM-DD HH:mm`) rather than locale-aware,
 * because the point of the value is to be the same for every reader.
 */
export const utcDateTime = (value: Date | string | number): string =>
  // eslint-disable-next-line no-restricted-syntax -- UTC on purpose, as above
  calendarDateOrInstantToDate(value)
    .toISOString()
    .slice(0, 16)
    .replace('T', ' ');

/**
 * A date for a FILE rather than a screen — the CSV exports, and anything else
 * a machine reads back. Same shape as {@link localisedDate}, so a user opening
 * the export still sees the date order their locale writes, but its digits
 * stay Latin for two reasons: the figures beside it in an export are raw values
 * that never went through Intl, so localising only the date would put two
 * numbering systems in one row; and a spreadsheet that meets Arabic-Indic
 * digits in a date column reads the whole column as text. For the same
 * spreadsheet, it carries none of the right-to-left marks Arabic puts between
 * a date's fields on screen.
 *
 * Anything a user reads on screen wants {@link localisedDate} instead.
 */
export const exportDate = (value: Date | string | number): string =>
  render('shortDate', value, true).replace(BIDI_MARKS, '');

/**
 * A time for a FILE, beside {@link exportDate} and for the same reasons: the
 * locale's short time, in Latin digits. Anything a user reads on screen wants
 * {@link localisedTime} instead.
 */
export const exportTime = (value: Date | string | number): string =>
  render('shortTime', value, true).replace(BIDI_MARKS, '');

/**
 * The app language's NUMERIC short-date pattern — the date that
 * {@link localisedDate} renders — in the token vocabulary the date fields
 * format and parse with (`dd`, `MM`, `yyyy` plus literal separators):
 * `dd/MM/yyyy` for English, French, Spanish, Portuguese, Lao and Arabic,
 * `dd.MM.yyyy` for Russian, `yyyy/MM/dd` for Dari and Pashto. It is what a
 * date field shows and accepts by default (#774), so a date keeps the same
 * component order and separators typed into a field as in the table cell
 * beside it (the cell may render its digits in the language's own numerals —
 * Arabic, Dari and Pashto — where the field keeps Latin digits). Reads the
 * locale, so a field re-renders its text and hint when the language changes.
 */
export const localeDateFormat = (): string =>
  dateParts(data(), 'shortDate', new Date(2000, 0, 1), LATIN)
    .map(part => {
      switch (part.type) {
        case 'day':
          return 'dd';
        case 'month':
          return 'MM';
        case 'year':
          return 'yyyy';
        default:
          return part.value.replace(BIDI_MARKS, '');
      }
    })
    .join('');

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/*
 * How long ago a moment was, in the fewest words that stay honest (issue
 * #1087) — for a standing indicator that is re-read at a glance, many times a
 * day, and must not grow wider than the state it qualifies:
 *
 *   under a minute → "just now"      (a count of seconds is noise)
 *   under an hour  → "2 min ago"
 *   under a day    → "3 hr ago"
 *   yesterday      → "yesterday"     (a calendar day, not a 24-hour window)
 *   older          → "14 Aug"        (relative stops being informative)
 *
 * CLDR's narrow relative time, not a "{{count}} min ago" string per language:
 * the narrow style yields the short forms above, and the correct short forms
 * in every other language, where a translated abbreviation wouldn't be the
 * locale's own (OMS-REG-FTR-03.23). "yesterday" is CLDR's word for one day
 * back, rather than "1 day ago"; the rungs above count, since "this minute"
 * would be a worse reading of a 40-second-old sync than "just now".
 */
export const localisedTimeAgo = (
  value: Date | string | number,
  now: Date = new Date()
): string => {
  const then = calendarDateOrInstantToDate(value);
  const elapsed = now.getTime() - then.getTime();

  // A clock skewed into the future reads as the present, never as a countdown.
  if (elapsed < MINUTE_MS) return t('label.just-now');
  if (elapsed < HOUR_MS)
    return unitsAgo(
      data(),
      cldrTag(locale()),
      Math.floor(elapsed / MINUTE_MS),
      'minute'
    );
  if (elapsed < 24 * HOUR_MS)
    return unitsAgo(
      data(),
      cldrTag(locale()),
      Math.floor(elapsed / HOUR_MS),
      'hour'
    );
  // Past a day, "yesterday" is a CALENDAR fact: 30 hours ago can be two dates
  // back, and calling that yesterday would be wrong.
  const days = differenceInCalendarDays(now, then);
  if (days === 1) return data().dates.yesterday;
  return localisedDayMonth(then);
};

// Friendly age for display, relative to today: whole years once a patient is
// at least one year old ("31 years", "1 year"), otherwise months and days
// ("5 months, 18 days", "10 days"). Mirrors the current app's getDisplayAge so
// the two front ends read identically (spec/patients rules § age). Returns ''
// for a missing or future date of birth, so callers fall back to the date.
export const getDisplayAge = (dateOfBirth: Date | string | number): string => {
  const now = new Date();
  const dob = calendarDateOrInstantToDate(dateOfBirth);
  if (dob.getTime() > now.getTime()) return '';
  const years = differenceInYears(now, dob);
  if (years >= 1) return tPlural('label.age-years', years);
  const months = differenceInMonths(now, dob);
  const days = differenceInDays(now, addMonths(dob, months));
  return `${months > 0 ? tPlural('label.age-months-and', months) : ''}${tPlural(
    'label.age-days',
    days
  )}`;
};
