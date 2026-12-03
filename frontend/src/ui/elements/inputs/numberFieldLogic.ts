/**
 * The NumberField state machine, as pure functions (no DOM, no signals) so the
 * tricky behaviour is unit-testable in vitest's node environment. The
 * component (NumberField.tsx) only wires these to events.
 *
 * The model (see the component header for the full contract):
 * - `processInput` runs on every input event over the whole prospective text:
 *   normalise → gate → (repair) → optionally commit. Committed values are
 *   always valid (rounded + clamped); the *text* is never rewritten to the
 *   clamped value mid-typing — canonicalising the display is `finalizeText`'s
 *   job (blur/Enter).
 * - "Incomplete" text ("-", "1.", "") is accepted as text but commits nothing
 *   (except clearing, which commits undefined immediately).
 * - An integer field (decimalLimit 0) accepts a typed fraction as text and
 *   commits it rounded, reporting the entry as adjusted ("1.2" → 1).
 * - All locale awareness comes from getNumberSymbols/parseNumber/formatNumber
 *   in src/intl — the same layer the coming Currency field will use.
 */
import {
  formatNumber,
  getNumberSymbols,
  parseNumber,
  type NumberSymbols,
} from '../../../intl/formatNumber';
import type { SupportedLocale } from '../../../intl/locales';

export type NumberFieldConstraints = {
  min: number;
  max: number;
  /** Max decimal places typeable/committed; 0 = integers. */
  decimalLimit: number;
  /** Pad the blurred display to at least this many decimals ("1" → "1.00"). */
  decimalMin?: number;
  /** Plain `String(value)` display — no grouping, no locale digits. */
  noFormatting?: boolean;
  /**
   * What an empty field stands for, for a parent that never stores empty:
   * clearing commits it, and an empty field left shows it (#1336).
   */
  emptyValue?: number;
};

export type ProcessedInput =
  { accepted: false } | { accepted: true; text: string; commit?: CommitResult };

/**
 * A committed value plus, when the round/clamp CHANGED what the text parsed
 * to, the number the user actually entered — how the component detects an
 * adjusted entry (its `onClamped`). Absent whenever the entry committed
 * as typed. `emptied` marks a keystroke that emptied a field with an
 * `emptyValue` — see `commitReports`.
 */
export type CommitResult = {
  value: number | undefined;
  adjustedFrom?: number;
  emptied?: true;
};

// Matches Latin, Arabic-Indic and extended-Arabic digits — the three digit
// systems our locales produce (LOCALE_META cldr: Arabic-Indic for
// Arabic, extended-Arabic for Dari and Pashto; parseNumber converts both back).
const DIGIT = '[0-9٠-٩۰-۹]';
const HAS_DIGIT = new RegExp(DIGIT);

const escapeRegex = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Bidi control marks that Intl formatting (ar) can embed around signs/digits;
// they must never survive into the editable text.
const BIDI_MARKS = /[\u061C\u200E\u200F\u200B]/g;

/**
 * Reduce a raw input string to candidate numeric text: drop whitespace,
 * grouping separators and bidi marks; normalise minus variants to ASCII `-`;
 * alias `.` to the locale decimal separator (numpads emit `.` regardless of
 * locale).
 *
 * Where the locale also groups with `.` (Spanish, Portuguese, Lao), a `.`
 * that reads as grouping stays grouping — more than one, beside a decimal
 * separator already there, or exactly three digits before the end: pasted
 * "1.234" is one thousand two hundred and thirty-four, not
 * one-point-two-three-four. Any other `.` is the numpad's decimal point.
 * Dropping it instead turned a Lao laptop's "1.5" into 15, silently. This
 * reads the whole text, so typed text keeps its `.` (see `shownText`): turned
 * into "1," at the first key, one thousand typed a key at a time read "1,000"
 * and was saved as 1.
 */
const normalize = (raw: string, symbols: NumberSymbols): string => {
  let s = raw.replace(BIDI_MARKS, '').replace(/\s/g, '');
  if (dotIsDecimal(s, symbols)) s = s.split('.').join(symbols.decimal);
  s = s.split(symbols.group).join('');
  const minus = symbols.minusSign.replace(BIDI_MARKS, '');
  if (minus && minus !== '-') s = s.split(minus).join('-');
  s = s.split('−').join('-'); // typographic minus
  return s;
};

const groupsWithDot = (symbols: NumberSymbols): boolean =>
  symbols.decimal !== '.' && symbols.group === '.';

/** Whether a `.` in the text is a decimal point — `normalize`'s rule. */
const dotIsDecimal = (s: string, symbols: NumberSymbols): boolean =>
  symbols.decimal !== '.' &&
  (symbols.group !== '.' ||
    (s.split('.').length === 2 &&
      !s.includes(symbols.decimal) &&
      !new RegExp(`\\.${DIGIT}{3}$`).test(s)));

/**
 * The text the field shows for a raw input: `normalize`'s, except that where
 * the locale groups with `.` a typed `.` stays as typed, for `normalize` to
 * read once the digits after it are in ("1.000" is one thousand, "1.5" one
 * and a half). Blur rewrites it to the locale's form.
 */
const shownText = (raw: string, symbols: NumberSymbols): string => {
  if (!groupsWithDot(symbols)) return normalize(raw, symbols);
  let s = raw.replace(BIDI_MARKS, '').replace(/\s/g, '');
  const minus = symbols.minusSign.replace(BIDI_MARKS, '');
  if (minus && minus !== '-') s = s.split(minus).join('-');
  return s.split('−').join('-'); // typographic minus
};

/**
 * Where `.` groups, a `.` read as grouping has to sit where a group can:
 * after a digit, before any decimal separator, every group but the one being
 * typed three digits long. Otherwise "1.5." would read as 15 and "1,5." keep
 * a `.` that means nothing.
 */
const dotsInPlace = (shown: string, symbols: NumberSymbols): boolean =>
  !groupsWithDot(symbols) ||
  !shown.includes('.') ||
  dotIsDecimal(shown, symbols) ||
  new RegExp(
    `^-?${DIGIT}+(?:\\.${DIGIT}{3})*(?:\\.${DIGIT}{0,2}|${escapeRegex(
      symbols.decimal
    )}${DIGIT}*)?$`
  ).test(shown);

const gateRegex = (
  o: NumberFieldConstraints,
  symbols: NumberSymbols
): RegExp => {
  const sign = o.min < 0 ? '-?' : '';
  // An integer field still takes a decimal separator and any digits after it,
  // so the commit rounds and reports the entry. Dropping the separator as a
  // rejected keystroke read "1.2" as 12 — ten times what was meant
  // (open-msupply-internal#1169).
  const frac = `(?:${escapeRegex(symbols.decimal)}${DIGIT}${
    o.decimalLimit > 0 ? `{0,${o.decimalLimit}}` : '*'
  })?`;
  return new RegExp(`^${sign}${DIGIT}*${frac}$`);
};

/**
 * How many characters an input event put in: the new text minus what it
 * shares with the previous text at both ends. A keystroke puts in at most one
 * (typing over a selection replaces it with one); a paste, drop or autofill
 * can put in many.
 */
const insertedLength = (raw: string, previous: string): number => {
  const shortest = Math.min(raw.length, previous.length);
  let start = 0;
  while (start < shortest && raw[start] === previous[start]) start++;
  let end = 0;
  while (
    end < shortest - start &&
    raw[raw.length - 1 - end] === previous[previous.length - 1 - end]
  )
    end++;
  return raw.length - start - end;
};

/** Valid-so-far text that doesn't yet parse to a committable number. */
export const isIncompleteText = (
  text: string,
  symbols: NumberSymbols
): boolean =>
  text !== '' && (!HAS_DIGIT.test(text) || text.endsWith(symbols.decimal));

const roundDp = (value: number, dp: number): number => {
  const factor = 10 ** dp;
  return Math.round(value * factor) / factor;
};

// Round + clamp + squash -0: every value handed to onChange passes through
// here, so the parent always holds a legal value even mid-typing.
const commitValue = (parsed: number, o: NumberFieldConstraints): number => {
  const v = Math.min(Math.max(roundDp(parsed, o.decimalLimit), o.min), o.max);
  return v === 0 ? 0 : v;
};

// The commit payload: carries the entered number only when the constraints
// adjusted it (`entered` compared against the final committed value — for the
// repair path that's the pre-repair parse, so a stripped sign counts too).
const commitResult = (entered: number, value: number): CommitResult =>
  entered === value ? { value } : { value, adjustedFrom: entered };

/** The blurred display: locale-formatted with grouping and decimal padding. */
export const displayString = (
  value: number | undefined,
  o: NumberFieldConstraints,
  locale: SupportedLocale
): string => {
  if (value === undefined) return '';
  if (o.noFormatting) return String(value);
  return formatNumber(value, {
    locale,
    minimumFractionDigits: o.decimalMin,
    maximumFractionDigits: o.decimalLimit,
  });
};

/**
 * The focused display: locale digits and decimal separator but no grouping
 * and no decimal padding — the caret-friendly form the user edits.
 */
export const editString = (
  value: number | undefined,
  o: NumberFieldConstraints,
  locale: SupportedLocale
): string => {
  if (value === undefined) return '';
  if (o.noFormatting) return String(value);
  return formatNumber(value, {
    locale,
    useGrouping: false,
    maximumFractionDigits: o.decimalLimit,
  });
};

/**
 * Process one input event's raw text. Not accepted → the component restores
 * the previous DOM value. Accepted → `text` is what the field shows; `commit`
 * (when present) is the value for onChange — undefined meaning cleared.
 * `previous` is the field's text before this event (omitted = empty).
 */
export const processInput = (
  raw: string,
  o: NumberFieldConstraints,
  locale: SupportedLocale,
  previous = ''
): ProcessedInput => {
  const symbols = getNumberSymbols(locale);
  // What the text means (gated and parsed), and what the field shows.
  const text = normalize(raw, symbols);
  const shown = shownText(raw, symbols);

  // Emptied: the text stays empty — so the next figure typed replaces it
  // whole — while the commit says what empty stands for.
  if (text === '')
    return {
      accepted: true,
      text,
      commit:
        o.emptyValue === undefined
          ? { value: undefined }
          : { value: o.emptyValue, emptied: true },
    };

  const gate = gateRegex(o, symbols);
  if (gate.test(text) && dotsInPlace(shown, symbols)) {
    if (isIncompleteText(text, symbols)) return { accepted: true, text: shown };
    const parsed = parseNumber(text, symbols.decimal);
    if (Number.isNaN(parsed)) return { accepted: true, text: shown };
    return {
      accepted: true,
      text: shown,
      commit: commitResult(parsed, commitValue(parsed, o)),
    };
  }

  // Gate failed on a single keystroke: drop it and leave the text as it was.
  // Repairing it would rewrite text the user is still building — "0.00" + "0"
  // would round to "0", so the next "1" reads "01".
  if (insertedLength(raw, previous) <= 1) return { accepted: false };

  // Gate failed on a paste ("$1,234.567", "-5" where negatives are banned,
  // over-precise decimals). Try to repair: parse what was given, strip a
  // banned sign, round to the decimal limit, and re-gate the result.
  const parsed = parseNumber(text, symbols.decimal);
  if (Number.isNaN(parsed)) return { accepted: false };
  const signed = o.min >= 0 ? Math.abs(parsed) : parsed;
  const value = roundDp(signed, o.decimalLimit);
  const repaired = editString(value === 0 ? 0 : value, o, locale);
  if (!gate.test(repaired)) return { accepted: false };
  return {
    accepted: true,
    text: repaired,
    commit: commitResult(parsed, commitValue(value, o)),
  };
};

/**
 * Blur/Enter: parse whatever text is present, produce the final (rounded,
 * clamped) value and its canonical display text. Unparseable → cleared, or
 * `emptyValue` shown, when the field has one.
 */
export const finalizeText = (
  text: string,
  o: NumberFieldConstraints,
  locale: SupportedLocale
): { value: number | undefined; text: string; adjustedFrom?: number } => {
  const symbols = getNumberSymbols(locale);
  const parsed = parseNumber(normalize(text, symbols), symbols.decimal);
  if (Number.isNaN(parsed))
    return o.emptyValue === undefined
      ? { value: undefined, text: '' }
      : { value: o.emptyValue, text: displayString(o.emptyValue, o, locale) };
  const value = commitValue(parsed, o);
  return {
    value,
    text: displayString(value, o, locale),
    ...(parsed === value ? {} : { adjustedFrom: parsed }),
  };
};

/**
 * What an integer field will save a typed fraction as ("1.2" → 1), for the
 * field to say so while the text still shows the fraction — undefined when
 * the field takes decimals or the text is whole.
 */
export const roundedFraction = (
  text: string,
  o: NumberFieldConstraints,
  locale: SupportedLocale
): number | undefined => {
  if (o.decimalLimit > 0) return undefined;
  const symbols = getNumberSymbols(locale);
  const parsed = parseNumber(normalize(text, symbols), symbols.decimal);
  if (Number.isNaN(parsed) || Number.isInteger(parsed)) return undefined;
  return commitValue(parsed, o);
};

/** Arrow-key stepping: from the current value (or 0/min when empty). */
export const stepValue = (
  current: number | undefined,
  delta: number,
  o: NumberFieldConstraints
): number => commitValue((current ?? Math.max(o.min, 0)) + delta, o);

/** Whether the current text already denotes `value` (sync-effect guard). */
export const textRepresents = (
  text: string,
  value: number | undefined,
  locale: SupportedLocale
): boolean => {
  const symbols = getNumberSymbols(locale);
  const normalized = normalize(text, symbols);
  if (normalized === '') return value === undefined;
  if (value === undefined) return false;
  return parseNumber(normalized, symbols.decimal) === value;
};

/** Exposed for the component's mid-typing sync guard. */
export const isIncomplete = (text: string, locale: SupportedLocale): boolean =>
  isIncompleteText(
    normalize(text, getNumberSymbols(locale)),
    getNumberSymbols(locale)
  );

/**
 * Whether a commit reaches the parent's onChange. Only a change does — except
 * a keystroke that empties a field with an `emptyValue`, which always does:
 * before emptyValue that keystroke committed `undefined`, a change from the
 * parent's number, so the parent always heard it, and a handler that does
 * more than store the figure (cancel a pending auto-allocation, mark the
 * draft dirty) still must when the field already held its emptyValue.
 * emptyValue changes what a clear reports, never whether it does.
 */
export const commitReports = (
  value: number | undefined,
  before: number | undefined,
  emptied = false
): boolean => emptied || value !== before;

/** The field's last commit, and what the parent made of it (its echo). */
export type LastCommit = {
  value: number | undefined;
  echo: number | undefined;
};

/**
 * Parent → display sync: whether a new parent `value` rewrites the text.
 * Not when it is the field's own commit echoing back, transformed or not —
 * the typed text survives until blur, and an emptied field stays empty under
 * the `emptyValue` it committed (#1336); not when the text already denotes
 * it; not mid-entry on an incomplete string.
 */
export const valueRewritesText = (
  value: number | undefined,
  text: string,
  focused: boolean,
  lastCommitted: LastCommit | undefined,
  locale: SupportedLocale
): boolean => {
  if (
    lastCommitted &&
    (value === lastCommitted.value || value === lastCommitted.echo)
  )
    return false;
  if (textRepresents(text, value, locale)) return false;
  if (focused && isIncomplete(text, locale)) return false;
  return true;
};
