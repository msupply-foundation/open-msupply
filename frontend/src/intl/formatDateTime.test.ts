import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  exportDate,
  exportTime,
  getDisplayAge,
  localeDateFormat,
  localisedDate,
  localisedDateTime,
  localisedDayMonth,
  localisedDayMonthNumeric,
  localisedMonthShort,
  localisedMonthYear,
  localisedMonthYearShort,
  localisedTime,
  localisedTimeAgo,
  monthNames,
  weekdayName,
} from './formatDateTime';
import { setDictionaries, setLocale } from './intl';
import commonEn from './locales/en/common.json';

// Seed the English catalog so the pluralised age keys resolve to real strings,
// and pin "today" so the derived age is deterministic. Dates are built with the
// local-time constructor (month is 0-indexed) so the calendar arithmetic is
// timezone-independent.
beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2025, 9, 1)); // 2025-10-01, local
});

afterAll(() => {
  vi.useRealTimers();
});

describe('getDisplayAge (spec/patients — age display)', () => {
  it('shows whole years once at least one year old', () => {
    expect(getDisplayAge(new Date(2024, 9, 1))).toBe('1 year'); // exactly 1y
    expect(getDisplayAge(new Date(1994, 5, 30))).toBe('31 years');
    // A birthday counts on the day, whatever the leap days between (#1755).
    expect(getDisplayAge('2023-10-01')).toBe('2 years');
    expect(getDisplayAge('2023-10-02')).toBe('1 year');
  });

  it('shows months and days when under one year old', () => {
    expect(getDisplayAge(new Date(2024, 9, 2))).toBe('11 months, 29 days');
    expect(getDisplayAge(new Date(2025, 3, 1))).toBe('6 months, 0 days');
    expect(getDisplayAge(new Date(2025, 8, 1))).toBe('1 month, 0 days');
  });

  it('shows days alone when under one month old', () => {
    expect(getDisplayAge(new Date(2025, 8, 21))).toBe('10 days');
    expect(getDisplayAge(new Date(2025, 8, 30))).toBe('1 day');
  });

  it('is empty for a future date of birth (caller falls back to the date)', () => {
    expect(getDisplayAge(new Date(2026, 0, 1))).toBe('');
  });

  // A stored date of birth is a calendar date (`YYYY-MM-DD`), and read as an
  // INSTANT it lands on UTC midnight — a day early west of Greenwich, and still
  // "the future" through the local morning east of it, where a baby born today
  // would show no age at all. These pass in every timezone only because the
  // string is read as a local calendar date.
  it('reads a calendar-date string as a local date, not a UTC instant', () => {
    expect(getDisplayAge('2025-10-01')).toBe('0 days'); // born today
    expect(getDisplayAge('2025-09-21')).toBe('10 days');
    expect(getDisplayAge('2025-04-01')).toBe('6 months, 0 days');
    expect(getDisplayAge('1994-06-30')).toBe('31 years');
  });
});

/*
 * A calendar date (`YYYY-MM-DD`, a GraphQL NaiveDate) shows the day it names,
 * in every zone (#1500). Read as a UTC instant, a date of birth of 1 October
 * shows as 30/09 anywhere west of Greenwich — so these fail on any machine,
 * because the suite runs west of UTC by default (vitest.config.ts).
 */
describe('calendar dates show the day they name (#1500)', () => {
  it('localisedDate', () => {
    expect(localisedDate('2025-10-01')).toBe('01/10/2025');
    expect(localisedDate('2026-01-01')).toBe('01/01/2026');
  });

  it('exportDate', () => {
    expect(exportDate('2025-10-01')).toBe('01/10/2025');
  });

  it('localisedMonthYear', () => {
    expect(localisedMonthYear('2025-10-01')).toBe('October 2025');
    // The 1st, the day a month starts on, is the day most west-of-UTC
    // readings slip back from.
    expect(localisedMonthYear('2026-01-01')).toBe('January 2026');
  });

  it('localisedMonthYear names the month in Lao', () => {
    setLocale('lo');
    try {
      expect(localisedMonthYear('2026-10-01')).toBe('ຕຸລາ 2026');
    } finally {
      setLocale('en');
    }
  });

  it('localisedMonthYear names the Gregorian month in Dari, not the Solar Hijri one', () => {
    setLocale('prs');
    try {
      // October, in Afghan Persian's own digits; left to the browser's
      // default calendar it would be Mizan (میزان) 1405.
      const label = localisedMonthYear('2026-10-01');
      expect(label).toContain('اکتوبر');
      expect(label).toContain('۲۰۲۶');
      expect(label).not.toMatch(/[0-9]/);
    } finally {
      setLocale('en');
    }
  });

  it('the shorter named forms', () => {
    expect(localisedMonthYearShort('2025-10-01')).toBe('Oct 2025');
    expect(localisedDayMonth('2025-10-01')).toBe('1 Oct');
    expect(localisedMonthShort('2025-10-01')).toBe('Oct');
  });

  it('a timestamp still shows the user’s own day and time', () => {
    const instant = new Date(2025, 9, 1, 23, 30);
    expect(localisedDate(instant.toISOString())).toBe('01/10/2025');
    expect(localisedTime(instant.toISOString())).toBe('23:30');
  });
});

/*
 * The sync cell's relative-time ladder (spec/chrome § sync status,
 * OMS-REG-FTR-03.23). `now` is passed explicitly rather than read off the fake
 * clock, because the caller ticks its own minutely `now` signal and the
 * formatter must age against THAT — a formatter reading the wall clock would
 * disagree with the re-render that produced it.
 */
describe('localisedTimeAgo — the sync line’s timing half', () => {
  const now = new Date(2025, 9, 1, 12, 0, 0); // 2025-10-01 12:00 local
  const ago = (ms: number) =>
    localisedTimeAgo(new Date(now.getTime() - ms), now);
  const SECOND = 1000;
  const MINUTE = 60 * SECOND;
  const HOUR = 60 * MINUTE;

  it('says "just now" under a minute — a count of seconds is noise', () => {
    expect(ago(0)).toBe('just now');
    expect(ago(45 * SECOND)).toBe('just now');
    expect(ago(59 * SECOND)).toBe('just now');
  });

  it('counts minutes in the narrow form, not the long one', () => {
    expect(ago(MINUTE)).toBe('1 min ago');
    expect(ago(2 * MINUTE)).toBe('2 min ago');
    // Truncates rather than rounds: a 119-second-old sync has not been 2
    // minutes, and a status line must never overstate the age.
    expect(ago(119 * SECOND)).toBe('1 min ago');
    expect(ago(59 * MINUTE)).toBe('59 min ago');
  });

  it('switches to hours at the hour', () => {
    expect(ago(HOUR)).toBe('1 hr ago');
    expect(ago(3 * HOUR)).toBe('3 hr ago');
    expect(ago(23 * HOUR)).toBe('23 hr ago');
  });

  it('names yesterday as a word, then gives up on relative entirely', () => {
    expect(ago(24 * HOUR)).toBe('yesterday'); // 2025-09-30 12:00
    expect(ago(6 * 24 * HOUR)).toBe('25 Sept'); // CLDR's British abbreviation
    expect(ago(48 * HOUR)).toBe('29 Sept');
  });

  it('treats "yesterday" as a CALENDAR day, not a 24-hour window', () => {
    // 30 hours before midday is the previous date, so it IS yesterday…
    expect(
      localisedTimeAgo(new Date(2025, 9, 1, 6, 0), new Date(2025, 9, 2, 12, 0))
    ).toBe('yesterday');
    // …but 30 hours before 06:00 is two dates back, and must not claim to be.
    expect(
      localisedTimeAgo(new Date(2025, 9, 1, 0, 0), new Date(2025, 9, 2, 6, 0))
    ).toBe('yesterday');
    expect(
      localisedTimeAgo(new Date(2025, 8, 30, 20, 0), new Date(2025, 9, 2, 6, 0))
    ).toBe('30 Sept');
  });

  it('reads a clock skewed into the future as the present, never a countdown', () => {
    expect(localisedTimeAgo(new Date(now.getTime() + 5 * MINUTE), now)).toBe(
      'just now'
    );
  });
});

describe('digit systems match the numbers beside them', () => {
  // Dates once came from date-fns in Latin digits in every language, while
  // the numbers on the same row went through Intl with the locale's own
  // numbering system — so an Arabic row read `٤٠%` battery beside a
  // `06/09/2026` date, two scripts in one line (cold-chain sensors
  // exploratory run, CCS-20260911-F8).
  const AT = new Date(2026, 8, 6, 21, 20);

  afterAll(() => setLocale('en'));

  it('renders an Arabic date and time in Arabic-Indic digits', async () => {
    setLocale('ar');
    expect(localisedDate(AT)).toMatch(/[٠-٩]/);
    expect(localisedDate(AT)).not.toMatch(/[0-9]/);
    expect(localisedTime(AT)).not.toMatch(/[0-9]/);
    expect(localisedDateTime(AT)).not.toMatch(/[0-9]/);
    expect(localisedMonthYear(AT)).not.toMatch(/[0-9]/);
  });

  it('leaves a Latin-digit locale in Latin digits', async () => {
    setLocale('en');
    expect(localisedDate(AT)).toBe('06/09/2026');
    setLocale('fr');
    expect(localisedDate(AT)).toMatch(/^[0-9]{2}\/[0-9]{2}\/[0-9]{4}$/);
  });

  // The date fields' default pattern (#774) is this module's short date, in
  // the fields' token vocabulary, so what a user types keeps the order and
  // separators of the cell beside it in every language — day-first with
  // slashes for the Latin-script languages, Lao and Arabic, dotted for
  // Russian, year-first for Dari and Pashto. Arabic pins the right-to-left
  // marks between its fields staying out of the pattern.
  it('hands the fields the language’s numeric short-date pattern', async () => {
    setLocale('en');
    expect(localeDateFormat()).toBe('dd/MM/yyyy');
    setLocale('fr');
    expect(localeDateFormat()).toBe('dd/MM/yyyy');
    setLocale('ru');
    expect(localeDateFormat()).toBe('dd.MM.yyyy');
    setLocale('ps');
    expect(localeDateFormat()).toBe('yyyy/MM/dd');
    setLocale('ar');
    expect(localeDateFormat()).toBe('dd/MM/yyyy');
  });

  // The languages that format as another (LOCALE_META cldr) take its pattern:
  // Djibouti French reads as French and Tetum, which CLDR doesn't have, as
  // English (GB). Lao writes its own, which is also day-first with slashes.
  it('follows the languages that format as another', async () => {
    setLocale('fr-DJ');
    expect(localeDateFormat()).toBe('dd/MM/yyyy');
    setLocale('tet');
    expect(localeDateFormat()).toBe('dd/MM/yyyy');
    setLocale('lo');
    expect(localeDateFormat()).toBe('dd/MM/yyyy');
  });

  it('keeps a date bound for a FILE in Latin digits', async () => {
    // The CSV exports: the figures beside the date in the same row are raw
    // values that never went through Intl, and a spreadsheet meeting
    // Arabic-Indic digits in a date column reads the column as text.
    setLocale('ar');
    expect(localisedDate(AT)).not.toMatch(/[0-9]/);
    expect(exportDate(AT)).toBe('06/09/2026');
  });

  it('keeps a time bound for a FILE in Latin digits, as its date is', async () => {
    // A dispensing record's Dispensed column joins the two: one cell must not
    // read in two digit systems.
    setLocale('ar');
    expect(localisedTime(AT)).not.toMatch(/[0-9]/);
    expect(exportTime(AT)).toMatch(/[0-9]/);
    expect(exportTime(AT)).not.toMatch(/[\u0660-\u0669\u06F0-\u06F9]/);
  });

  it('reads one digit system across every rung of “how long ago”', async () => {
    // The rungs once came from two different tag tables, one naming a bare
    // `ar` that ICU resolves to Latin digits while the numbers' pinned Arabic
    // to `ar-u-nu-arab`. Then an Arabic indicator read `قبل 3 ساعات` for three
    // hours and `١٤ أغسطس` once it aged past a day — one indicator, two digit
    // systems, an hour apart.
    setLocale('ar');
    const now = new Date(2026, 8, 6, 21, 20);
    const ago = (ms: number) =>
      localisedTimeAgo(new Date(now.getTime() - ms), now);

    const MIN = 60_000;
    expect(ago(3 * 60 * MIN)).not.toMatch(/[0-9]/); // hours
    expect(ago(45 * MIN)).not.toMatch(/[0-9]/); // minutes
    expect(ago(40 * 24 * 60 * MIN)).not.toMatch(/[0-9]/); // "14 Aug"
    // And a Latin locale is still untouched on every rung.
    setLocale('en');
    expect(ago(3 * 60 * MIN)).toBe('3 hr ago');
  });
});

/*
 * One source for every date a user reads (OMS-REG-I18N-01.38): CLDR, in the
 * app language, for the named forms the charts, date pickers and cards use as
 * much as for the table cells. The charts once wrote English month names
 * whatever the language, and the date pickers asked the browser for the app's
 * own language codes, which it doesn't know as such (`tet`, `prs`).
 */
describe('every date a user reads is in the app language (OMS-REG-I18N-01.38)', () => {
  const AT = new Date(2026, 10, 5, 14, 7); // Thu 5 Nov 2026, 14:07

  afterAll(() => setLocale('en'));

  it('writes the chart and card forms in the app language', () => {
    setLocale('fr');
    expect(localisedMonthShort(AT)).toBe('nov.');
    expect(localisedMonthYearShort(AT)).toBe('nov. 2026');
    expect(localisedDayMonth(AT)).toBe('5 nov.');
    expect(localisedDayMonthNumeric(AT)).toBe('05/11');
    setLocale('ru');
    expect(localisedMonthYear(AT)).toBe('ноябрь 2026 г.');
  });

  it('names months and weekdays for the date pickers in the app language', () => {
    setLocale('fr');
    expect(monthNames()[10]).toEqual({ short: 'nov.', long: 'novembre' });
    expect(weekdayName(AT, 'long')).toBe('jeudi');
    expect(weekdayName(AT, 'narrow')).toBe('J');
    // A month standing alone, not as it reads inside a date (`5 нояб.`).
    setLocale('ru');
    expect(monthNames()[10].long).toBe('ноябрь');
  });

  it('names the Gregorian month for Dari and Pashto, never the Solar Hijri one', () => {
    setLocale('prs');
    expect(monthNames()[10].long).toBe('نومبر');
    setLocale('ps');
    expect(localisedMonthYear(AT)).toBe('۲۰۲۶ نومبر');
  });

  it('writes Tetum dates as English, as CLDR has no Tetum', () => {
    setLocale('tet');
    expect(localisedMonthYear(AT)).toBe('November 2026');
    expect(localisedDate(AT)).toBe('05/11/2026');
  });

  // A table column of dates reads best at one width: the locale's own order
  // and separators, at a two-digit day and month and a four-digit year, where
  // the locale's short date alone would be narrower (Spanish `5/11/26`).
  it('writes a short date at full width in the locale’s own order', () => {
    setLocale('es');
    expect(localisedDate(AT)).toBe('05/11/2026');
    setLocale('ru');
    expect(localisedDate(AT)).toBe('05.11.2026');
    setLocale('prs');
    expect(localisedDate(AT)).toBe('۲۰۲۶/۱۱/۰۵');
    setLocale('en');
    expect(localisedDateTime(AT)).toBe('05/11/2026, 14:07');
  });
});

/*
 * CLDR has no single-letter Pashto weekdays, so a Pashto date picker's
 * columns came out English (#3154); cldrOverrides.ts supplies them. Dari's
 * are CLDR's own.
 */
describe('Pashto weekdays where CLDR has none (OMS-REG-I18N-01.43)', () => {
  const AT = new Date(2026, 10, 5, 14, 7); // Thu 5 Nov 2026

  afterAll(() => setLocale('en'));

  it('heads a Pashto date picker’s columns with Pashto letters', () => {
    setLocale('ps');
    const week = Array.from(
      { length: 7 },
      (_, d) => new Date(2026, 10, 1 + d) // Sun 1 Nov 2026 onwards
    );
    expect(week.map(d => weekdayName(d, 'narrow'))).toEqual([
      'ي',
      'د',
      'د',
      'څ',
      'پ',
      'ج',
      'ا',
    ]);
    expect(weekdayName(AT, 'long')).toBe('پينځنۍ');
    setLocale('prs');
    expect(weekdayName(AT, 'narrow')).toBe('پ');
  });
});

/*
 * Desktop Chromium (Chrome, Edge, the Electron shell) carries no Lao date
 * data, and asked for Lao wrote English: "ລາຍງານ November 2026" on the HANSA
 * tile, "4 min ago" in the footer (#2940, #2857). Lao now formats from its
 * bundled CLDR data on every device (OMS-REG-I18N-01.39), so this holds
 * whatever the browser carries.
 */
describe('Lao, whatever the browser carries (OMS-REG-I18N-01.39)', () => {
  const AT = new Date(2026, 10, 5, 14, 7);
  const now = new Date(2026, 10, 5, 14, 11);

  afterAll(() => setLocale('en'));

  it('writes months, dates and times ago in Lao', () => {
    setLocale('lo');
    expect(localisedMonthYear(AT)).toBe('ພະຈິກ 2026');
    expect(localisedTimeAgo(AT, now)).toBe('4 ນທ. ກ່ອນ');
    expect(localisedTimeAgo(new Date(2026, 10, 4, 9, 0), now)).toBe('ມື້ວານ');
    expect(localisedTimeAgo(new Date(2026, 9, 14, 9, 0), now)).toBe('14 ຕ.ລ.');
    expect(monthNames()[10].long).toBe('ພະຈິກ');
    expect(localisedDate(AT)).toBe('05/11/2026');
    expect(localeDateFormat()).toBe('dd/MM/yyyy');
  });
});

/*
 * A date bound for a FILE (OMS-REG-I18N-01.40) is the locale's short date in
 * Latin digits and without the right-to-left marks Arabic writes between its
 * fields on screen: a spreadsheet reads either as text, not a date.
 */
describe('a date for a file (OMS-REG-I18N-01.40)', () => {
  const AT = new Date(2026, 8, 6, 21, 20);

  afterAll(() => setLocale('en'));

  it('writes an Arabic date with no direction marks', () => {
    setLocale('ar');
    expect(localisedDate(AT)).toMatch(/‏/);
    expect(exportDate(AT)).toBe('06/09/2026');
  });

  it('writes a Dari date year-first in Latin digits', () => {
    setLocale('prs');
    expect(exportDate(AT)).toBe('2026/09/06');
  });
});
