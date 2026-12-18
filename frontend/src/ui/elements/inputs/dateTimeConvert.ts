/*
 * Pure conversions shared by DateField / DateTimeField / TimeField. All local
 * arithmetic uses the device timezone (see ui-standards/inputs.md § Dates &
 * times) on plain JS Dates; the parsing and formatting here use no date
 * library. The default pattern is the app language's numeric short date
 * (`localeDateFormat()`), the same date the table cells render, and month
 * names come from `monthNames()`: both are src/intl boundary imports recorded
 * in src/ui/CLAUDE.md. They follow the APP language, not the device locale: a
 * French UI shows "juil.", whatever the OS is set to.
 */

import {
  locale,
  localeDateFormat,
  monthNames,
  toLatinDigits,
} from '../../../intl';
import {
  dateToCalendarDate,
  calendarDateToDate,
  calendarDateToInstant,
} from '../../../intl/calendarDate';

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * A stored UTC instant → the local `{ date: 'YYYY-MM-DD', time: 'HH:mm' }` the
 * combined field edits (device tz). Empty/invalid → null.
 */
export const instantToLocalParts = (
  utc: string | null | undefined
): { date: string; time: string } | null => {
  if (!utc) return null;
  const d = new Date(utc);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: dateToCalendarDate(d),
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
};

/**
 * Local date `YYYY-MM-DD` + time `HH:mm` (device tz) → UTC ISO instant. A
 * datetime string with no zone is parsed as local (ES spec), so `toISOString()`
 * gives the right UTC instant. No date → null (an instant needs a day); a blank
 * time defaults to midnight.
 */
export const localPartsToInstant = (
  dateIso: string,
  timeHHmm: string
): string | null => {
  if (!dateIso) return null;
  const d = new Date(`${dateIso}T${timeHHmm || '00:00'}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * As `localPartsToInstant`, for the inclusive end of a range: a blank time is
 * the end of the day, as the date-only range filters widen it, and a typed
 * time runs to the last instant of its minute.
 */
export const localPartsToEndInstant = (
  dateIso: string,
  timeHHmm: string
): string | null => {
  if (!timeHHmm) {
    if (!calendarDateToDate(dateIso)) return null;
    return calendarDateToInstant(dateIso, { endOfDay: true });
  }
  const start = localPartsToInstant(dateIso, timeHHmm);
  return start && new Date(Date.parse(start) + 59_999).toISOString();
};

/** A new `Date` `days` after `d` (negative goes back); device-local. */
export const addDays = (d: Date, days: number): Date => {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
};

/** The most recent Monday on or before `d` (ISO week start), as a new Date. */
export const startOfWeek = (d: Date): Date =>
  addDays(d, -((d.getDay() + 6) % 7)); // getDay(): 0 Sun … 6 Sat

/**
 * Default display/parse format for the date fields: the app language's numeric
 * short date (`dd/MM/yyyy` in English) — the same pattern the read-only
 * `localisedDate` renders in tables and panels, so a date looks the same typed
 * as displayed, and the empty hint reads `DD/MM/YYYY` (#774). A function, not
 * a constant: it reads the locale.
 */
export const defaultDateFormat = (): string => localeDateFormat();

const TOKEN = /yyyy|yy|MMMM|MMM|MM|M|dd|d/g;

// Placeholder token letters per language — only the letters that differ from
// English (day/year initials): French jour/année → J/A; M (mois) coincides.
// Languages absent here (en, ar — the MUI convention keeps Latin tokens for
// ar) fall through to the English letters.
const PLACEHOLDER_LETTERS: Record<string, Record<string, string>> = {
  fr: { d: 'J', y: 'A' },
};

/**
 * A token `format` → the empty-field HINT the user sees (ui-standards/inputs.md
 * § Dates & times): the format's token letters localised to the app language
 * and presented UPPERCASE (`dd/MM/yyyy` → `DD/MM/YYYY`, French `JJ/MM/
 * AAAA`) — never the raw format string, whose lowercase English mnemonics mean
 * nothing in French. Display-only: typed parsing still follows the format.
 */
export const formatPlaceholder = (format: string): string => {
  const language = locale().split('-')[0];
  const letters = PLACEHOLDER_LETTERS[language] ?? {};
  return format.replace(TOKEN, tok => {
    const letter = letters[tok[0]] ?? tok[0].toUpperCase();
    return letter.repeat(tok.length);
  });
};

/**
 * A calendar date `YYYY-MM-DD` → a display string per a token `format` (`d`,
 * `dd`, `M`, `MM`, `MMM`, `MMMM`, `yy`, `yyyy`; anything else is a literal).
 * Month names are in the app language. Empty/invalid → ''.
 */
export const formatCalendarDate = (
  iso: string | null | undefined,
  format = defaultDateFormat()
): string => {
  const d = calendarDateToDate(iso);
  if (!d) return '';
  const names = monthNames();
  return format.replace(TOKEN, tok => {
    switch (tok) {
      case 'yyyy':
        return String(d.getFullYear());
      case 'yy':
        return pad(d.getFullYear() % 100);
      case 'MMMM':
        return names[d.getMonth()].long;
      case 'MMM':
        return names[d.getMonth()].short;
      case 'MM':
        return pad(d.getMonth() + 1);
      case 'M':
        return String(d.getMonth() + 1);
      case 'dd':
        return pad(d.getDate());
      case 'd':
        return String(d.getDate());
      default:
        return tok;
    }
  });
};

/**
 * Digits typed with no separators (`01012020`, `010120`) → one part per
 * component, in the format's order: day and month two digits each, the year
 * four or two. Any other length → null.
 */
const splitDigits = (
  digits: string,
  order: ('d' | 'M' | 'y')[]
): string[] | null => {
  const yearLength = digits.length - 2 * (order.length - 1);
  if (yearLength !== 4 && yearLength !== 2) return null;
  let at = 0;
  return order.map(kind => {
    const width = kind === 'y' ? yearLength : 2;
    at += width;
    return digits.slice(at - width, at);
  });
};

/**
 * Typed date text → ISO `YYYY-MM-DD`, interpreting the day/month/year ORDER
 * from `format`. Lenient about separators (`/ - .`, spaces), month form
 * (numeric or a localised name) and digit system (Latin, Arabic-Indic or
 * extended Arabic); digits with no separators split by the format's widths
 * (`01012020` → 01/01/2020 in `dd/MM/yyyy`). A format with no day token
 * (`MMM yyyy`, a month-only field) reads a month and year as that month's
 * 1st. '' → null (cleared); anything unparseable or out-of-range →
 * undefined (invalid — the caller keeps the text for a fix).
 */
export const parseDateInput = (
  text: string,
  format = defaultDateFormat()
): string | null | undefined => {
  // A Dari or Pashto keyboard types extended-Arabic digits (`۰۸`), an Arabic
  // one Arabic-Indic (`٠٨`); both read as the Latin digits they stand for
  // (#1327).
  const s = toLatinDigits(text.trim());
  if (!s) return null;

  // The order the three components appear in the format.
  const order: ('d' | 'M' | 'y')[] = [];
  format.replace(TOKEN, tok => {
    const kind = tok[0] === 'd' ? 'd' : tok[0] === 'M' ? 'M' : 'y';
    if (!order.includes(kind)) order.push(kind);
    return tok;
  });
  const monthOnly = order.length === 2 && !order.includes('d');
  if (order.length !== 3 && !monthOnly) return undefined;

  // Parts: runs of digits or letters, in order (month names have letters).
  // "Letters" include combining marks: Lao vowel signs (the `ິ` in `ມິ.ຖ.`,
  // the `ຸ` in `ຕຸລາ`) are marks, not letters, and a name must stay one run.
  // Some languages abbreviate a month with INTERNAL dots (Lao `ຕ.ລ.`), which
  // this split would cut into two letter runs — drop a separator that sits
  // between two LETTERS, in the text, so both sides see the same token; the
  // names additionally lose a TRAILING dot (`oct.`, `ຕລ.`, the abbreviation
  // mark). A separator between digits stands (`23.04.2023` must stay three
  // parts).
  let parts: string[] | null = s
    .replace(/(?<=[\p{L}\p{M}])[.,'’](?=[\p{L}\p{M}])/gu, '')
    .match(/[\p{L}\p{M}]+|\d+/gu);
  if (parts?.length === 1 && /^\d+$/.test(parts[0]))
    parts = splitDigits(parts[0], order);
  if (!parts || parts.length !== order.length) return undefined;

  const names = monthNames().map(n => ({
    short: n.short
      .replace(/(?<=[\p{L}\p{M}])[.,'’](?=[\p{L}\p{M}])/gu, '')
      .replace(/(?<=[\p{L}\p{M}])[.,'’]+$/u, ''),
    long: n.long
      .replace(/(?<=[\p{L}\p{M}])[.,'’](?=[\p{L}\p{M}])/gu, '')
      .replace(/(?<=[\p{L}\p{M}])[.,'’]+$/u, ''),
  }));
  let day = monthOnly ? 1 : 0;
  let month = 0;
  let year = 0;
  for (let i = 0; i < order.length; i++) {
    const part = parts[i];
    const kind = order[i];
    if (kind === 'M' && /\D/.test(part)) {
      const p = part.toLowerCase();
      const idx = names.findIndex(
        n =>
          n.short.toLowerCase() === p ||
          n.long.toLowerCase() === p ||
          n.long.toLowerCase().startsWith(p)
      );
      if (idx === -1) return undefined;
      month = idx + 1;
    } else if (/^\d+$/.test(part)) {
      const n = Number(part);
      if (kind === 'd') day = n;
      else if (kind === 'M') month = n;
      else year = n;
    } else {
      return undefined;
    }
  }

  if (year < 100) year += year < 70 ? 2000 : 1900; // 2-digit year
  const date = new Date(year, month - 1, day);
  // Reject overflow (e.g. 31 Feb) — the constructed date must match the parts.
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  )
    return undefined;
  return dateToCalendarDate(date);
};

/** A `{ hour, minute }` time value (Kobalte TimeField's shape). */
export interface TimeValue {
  hour?: number;
  minute?: number;
}

/** `HH:mm` → `{ hour, minute }` (Kobalte's value), or undefined when empty. */
export const hhmmToTime = (
  hhmm: string | null | undefined
): TimeValue | undefined => {
  if (!hhmm) return undefined;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return undefined;
  return { hour: h, minute: m };
};

/** A `{ hour, minute }` time → `HH:mm`, or null when either part is missing. */
export const timeToHhmm = (t: TimeValue | null | undefined): string | null => {
  if (!t || t.hour == null || t.minute == null) return null;
  return `${pad(t.hour)}:${pad(t.minute)}`;
};

/**
 * ARIA for Kobalte's AM/PM segment. Kobalte gives it the hour's spin-button
 * values: `aria-valuenow="PM"` (not a number, so invalid ARIA) over a 0–59
 * range. As a spin button between two values it reads 0 (AM) or 1 (PM), with
 * the words in `aria-valuetext` (#3221). Other segments get nothing extra.
 */
export const dayPeriodAria = (
  segment: string,
  hour: number | undefined
): Record<string, string | number | undefined> =>
  segment === 'dayPeriod'
    ? {
        'aria-valuemin': 0,
        'aria-valuemax': 1,
        'aria-valuenow': hour === undefined ? undefined : hour >= 12 ? 1 : 0,
      }
    : {};
