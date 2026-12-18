import { describe, expect, it } from 'vitest';
import { setLocale } from '../../../intl';
import { SUPPORTED_LOCALES } from '../../../intl/locales';
import { calendarDateToInstant } from '../../../intl/calendarDate';
import {
  dayPeriodAria,
  addDays,
  defaultDateFormat,
  formatCalendarDate,
  formatPlaceholder,
  localPartsToEndInstant,
  localPartsToInstant,
  parseDateInput,
  startOfWeek,
} from './dateTimeConvert';

describe('addDays / startOfWeek', () => {
  it('addDays moves forward and back, crossing month boundaries', () => {
    expect(addDays(new Date(2026, 6, 22), 30).getMonth()).toBe(7); // Jul → Aug
    expect(addDays(new Date(2026, 6, 1), -1).getDate()).toBe(30); // → Jun 30
  });

  it('addDays does not mutate its argument', () => {
    const d = new Date(2026, 6, 22);
    addDays(d, 5);
    expect(d.getDate()).toBe(22);
  });

  it('startOfWeek is the most recent Monday (ISO week); Monday is its own start', () => {
    expect(startOfWeek(new Date(2026, 6, 22)).getDate()).toBe(20); // Wed → Mon 20
    expect(startOfWeek(new Date(2026, 6, 20)).getDate()).toBe(20); // Mon → Mon
    expect(startOfWeek(new Date(2026, 6, 26)).getDate()).toBe(20); // Sun → Mon 20
    expect(startOfWeek(new Date(2026, 6, 22)).getDay()).toBe(1);
  });
});

describe('OMS-REG-CAT-04.50 — local parts to an instant', () => {
  it('a blank time is midnight for a start', () => {
    expect(localPartsToInstant('2026-11-27', '')).toBe(
      new Date(2026, 10, 27, 0, 0).toISOString()
    );
  });

  it('a blank time is the last instant of the day for a range end', () => {
    expect(localPartsToEndInstant('2026-11-27', '')).toBe(
      new Date(2026, 10, 27, 23, 59, 59, 999).toISOString()
    );
  });

  it('a blank-time range end is the same instant the date-only filters send', () => {
    expect(localPartsToEndInstant('2026-11-27', '')).toBe(
      calendarDateToInstant('2026-11-27', { endOfDay: true })
    );
  });

  it('a range end keeps the whole of a typed minute', () => {
    expect(localPartsToEndInstant('2026-11-27', '14:30')).toBe(
      new Date(2026, 10, 27, 14, 30, 59, 999).toISOString()
    );
  });

  it('a range end with no date is null', () => {
    expect(localPartsToEndInstant('', '14:30')).toBeNull();
  });
});

// The fields' default format is NUMERIC (#774; ui-standards/inputs.md § Dates &
// times): a spelled-out month (`19 Sep 2026`) is not what a date field shows or
// hints, and the English default is the day-first `dd/MM/yyyy`. The app
// language is English here (the intl module's default), so these pin the
// English shape; the per-language pattern is formatDateTime's test.
describe('default date format (numeric, #774)', () => {
  it('is dd/MM/yyyy in English', () => {
    expect(defaultDateFormat()).toBe('dd/MM/yyyy');
  });

  it('renders a value as digits only, zero-padded', () => {
    expect(formatCalendarDate('2026-09-19')).toBe('19/09/2026');
    expect(formatCalendarDate('2026-01-05')).toBe('05/01/2026');
  });

  it('hints the empty field as DD/MM/YYYY', () => {
    expect(formatPlaceholder(defaultDateFormat())).toBe('DD/MM/YYYY');
  });

  it('parses the numeric form it shows, leniently about separators and padding', () => {
    expect(parseDateInput('19/09/2026')).toBe('2026-09-19');
    expect(parseDateInput('19-09-2026')).toBe('2026-09-19');
    expect(parseDateInput('19.9.26')).toBe('2026-09-19');
    expect(parseDateInput('5/1/2026')).toBe('2026-01-05');
  });

  it('still understands a typed month name, and rejects an impossible day', () => {
    expect(parseDateInput('19 Sep 2026')).toBe('2026-09-19');
    expect(parseDateInput('31/02/2026')).toBeUndefined();
  });

  it('an explicit format still wins over the default', () => {
    expect(formatCalendarDate('2026-09-19', 'dd MMM yyyy')).toBe(
      '19 Sept 2026'
    );
    expect(formatCalendarDate('2026-09-19', 'MM/dd/yyyy')).toBe('09/19/2026');
    expect(parseDateInput('09/19/2026', 'MM/dd/yyyy')).toBe('2026-09-19');
  });

  it('reads a month-only format as the 1st of that month', () => {
    expect(formatCalendarDate('2026-10-01', 'MMM yyyy')).toBe('Oct 2026');
    expect(parseDateInput('Oct 2026', 'MMM yyyy')).toBe('2026-10-01');
    expect(parseDateInput('october 26', 'MMM yyyy')).toBe('2026-10-01');
    expect(parseDateInput('10/2026', 'MMM yyyy')).toBe('2026-10-01');
    expect(parseDateInput('13 Oct 2026', 'MMM yyyy')).toBeUndefined();
  });

  // Every language the app can be read in, so a language added later is
  // covered too: its default must be one day, one month and one year token
  // between separators, and a date shown in it must read back as that day.
  it('round-trips the default of every language', async () => {
    const tokens = /yyyy|yy|MM|M|dd|d/g;
    try {
      for (const language of SUPPORTED_LOCALES) {
        setLocale(language);
        const pattern = defaultDateFormat();
        const kinds = (pattern.match(tokens) ?? []).map(token => token[0]);
        expect(kinds.sort(), `${language}: ${pattern}`).toEqual([
          'M',
          'd',
          'y',
        ]);
        expect(pattern.replace(tokens, ''), `${language}: ${pattern}`).toMatch(
          /^[^\p{L}]+$/u
        );
        const shown = formatCalendarDate('2026-09-14');
        expect(parseDateInput(shown), `${language}: "${shown}"`).toBe(
          '2026-09-14'
        );
      }
    } finally {
      setLocale('en');
    }
  });
  // A month-only field's format round-trips in every app language: every
  // month, shown by its short (`MMM yyyy`) or long (`MMMM yyyy`) name and
  // re-typed, still lands on that month's 1st. French short names end in a dot
  // (`oct.`, `janv.`) and no longer match the typed text once the dot is
  // separated off, so they survive only through the long-name prefix fallback.
  // Lao names carry vowel signs (combining marks, not letters) next to their
  // dots (`ມິ.ຖ.`, `ຕຸລາ`), so every month is tried, not just one.
  it('round-trips the month format of every language', async () => {
    try {
      for (const language of SUPPORTED_LOCALES) {
        setLocale(language);
        for (const format of ['MMM yyyy', 'MMMM yyyy']) {
          for (let month = 1; month <= 12; month++) {
            const iso = `2026-${String(month).padStart(2, '0')}-01`;
            const shown = formatCalendarDate(iso, format);
            expect(shown, `${language} ${format}: "${shown}"`).not.toBe('');
            expect(
              parseDateInput(shown, 'MMM yyyy'),
              `${language} ${format}: "${shown}"`
            ).toBe(iso);
          }
        }
      }
    } finally {
      setLocale('en');
    }
  });

  // The browser's default calendar for Dari and Pashto is Solar Hijri, so
  // without `calendar: 'gregory'` October would show as Mizan (میزان) in Dari
  // and Tala (تله) in Pashto, a month the stored value only partly overlaps.
  // Only January and October are pinned: other months' spellings change
  // between ICU versions.
  it('names the Gregorian months in Dari and Pashto', async () => {
    try {
      for (const [language, january] of [
        ['prs', 'جنوری'],
        ['ps', 'جنوري'],
      ] as const) {
        setLocale(language);
        expect(formatCalendarDate('2026-01-01', 'MMMM yyyy')).toBe(
          `${january} 2026`
        );
        expect(formatCalendarDate('2026-10-01', 'MMMM yyyy')).toBe(
          'اکتوبر 2026'
        );
        expect(formatCalendarDate('2026-10-01', 'MMM yyyy')).toBe(
          'اکتوبر 2026'
        );
        expect(parseDateInput('اکتوبر 2026', 'MMM yyyy')).toBe('2026-10-01');
      }
    } finally {
      setLocale('en');
    }
  });
});

// #1327: a Dari or Pashto keyboard types extended-Arabic digits, an Arabic
// one Arabic-Indic; a date typed in either must commit, not be dropped.
describe('OMS-REG-I18N-01.42 — dates typed in the locale’s own digits', () => {
  const EXTENDED = '۰۱۲۳۴۵۶۷۸۹';
  const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
  const inDigits = (s: string, digits: string) =>
    s.replace(/\d/g, d => digits[Number(d)]);

  it('parses a date typed in extended-Arabic digits in Dari and Pashto', () => {
    try {
      for (const language of ['prs', 'ps'] as const) {
        setLocale(language);
        const typed = inDigits(formatCalendarDate('2027-06-10'), EXTENDED);
        expect(typed, language).toMatch(/[۰-۹]/);
        expect(parseDateInput(typed), `${language}: "${typed}"`).toBe(
          '2027-06-10'
        );
      }
    } finally {
      setLocale('en');
    }
  });

  it('parses a date typed in Arabic-Indic digits in Arabic', () => {
    try {
      setLocale('ar');
      const typed = inDigits(formatCalendarDate('2027-06-10'), ARABIC_INDIC);
      expect(parseDateInput(typed), `"${typed}"`).toBe('2027-06-10');
    } finally {
      setLocale('en');
    }
  });

  it('parses a month name with extended-Arabic digits', () => {
    try {
      setLocale('prs');
      expect(parseDateInput('۱۰ اکتوبر ۲۰۲۶', 'dd MMMM yyyy')).toBe(
        '2026-10-10'
      );
      expect(parseDateInput('اکتوبر ۲۰۲۶', 'MMM yyyy')).toBe('2026-10-01');
    } finally {
      setLocale('en');
    }
  });

  it('still rejects an impossible date typed in extended-Arabic digits', () => {
    try {
      setLocale('prs');
      expect(parseDateInput('۲۰۲۷/۰۲/۳۱', 'yyyy/MM/dd')).toBeUndefined();
    } finally {
      setLocale('en');
    }
  });
});

// Kobalte gives the AM/PM segment aria-valuenow="PM" over 0–59, which is
// invalid ARIA (axe aria-valid-attr-value, #3221). It reads 0/1 instead.
describe('dayPeriodAria — the AM/PM segment as a 0/1 spin button', () => {
  it('reads 0 for a morning hour and 1 for an afternoon one', () => {
    expect(dayPeriodAria('dayPeriod', 9)).toEqual({
      'aria-valuemin': 0,
      'aria-valuemax': 1,
      'aria-valuenow': 0,
    });
    expect(dayPeriodAria('dayPeriod', 12)['aria-valuenow']).toBe(1);
    expect(dayPeriodAria('dayPeriod', 23)['aria-valuenow']).toBe(1);
  });

  it('leaves the value out while there is no time', () => {
    expect(dayPeriodAria('dayPeriod', undefined)['aria-valuenow']).toBe(
      undefined
    );
  });

  it('adds nothing to the hour and minute segments', () => {
    expect(dayPeriodAria('hour', 9)).toEqual({});
    expect(dayPeriodAria('minute', 9)).toEqual({});
  });
});

describe('OMS-REG-INV-03.112 — digits typed with no separators', () => {
  it('reads them by the format’s widths, with a four- or two-digit year', () => {
    expect(parseDateInput('01012020')).toBe('2020-01-01');
    expect(parseDateInput('010120')).toBe('2020-01-01');
    expect(parseDateInput('31122030')).toBe('2030-12-31');
    expect(parseDateInput('20200102', 'yyyy/MM/dd')).toBe('2020-01-02');
    expect(parseDateInput('01022020', 'MM/dd/yyyy')).toBe('2020-01-02');
    expect(parseDateInput('102026', 'MMM yyyy')).toBe('2026-10-01');
  });

  it('refuses any other length and an impossible day', () => {
    expect(parseDateInput('0101202')).toBeUndefined();
    expect(parseDateInput('1012020')).toBeUndefined();
    expect(parseDateInput('2020')).toBeUndefined();
    expect(parseDateInput('31022020')).toBeUndefined();
  });
});
