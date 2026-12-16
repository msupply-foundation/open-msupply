/*
 * Where the bundled data deliberately differs from CLDR, and why.
 *
 * CLDR is thin for some languages: where it has no form of its own, ICU
 * falls back to its root data, which is English (Pashto's single-letter
 * weekdays are `S M T W T F S`). scripts/generate-cldr-data.mjs writes each
 * file from Node's CLDR, then applies these on top, so regenerating keeps
 * them rather than quietly undoing them.
 *
 * Each one records the CLDR value it replaces. The generator stops when CLDR
 * no longer has that value: if CLDR now has ours, the override can go; if
 * CLDR has moved on to something else, it needs a look. The renderer check in
 * cldr.test.ts puts the CLDR values back before comparing with Node's Intl,
 * so it still checks the renderer against CLDR itself.
 *
 * A gap here is a gap in CLDR too: raising it through CLDR's Survey Tool
 * (https://cldr.unicode.org) fixes it for every browser, and the generator
 * then says when to delete the override.
 *
 * Dependency-free on purpose, as cldrFormats.ts is: the generator imports it.
 */

export interface CldrOverride {
  /** Where in the locale's data file, key by key from the top. */
  path: string[];
  /** What CLDR has there, as the generator reads it from Node. */
  cldr: unknown;
  /** What the app writes instead. */
  value: unknown;
  /** Why, and who asked (an issue). */
  reason: string;
}

/** The left-to-right mark CLDR writes beside a Pashto minus sign. */
const LRM = '\u200e';

/** A Pashto hour, as CLDR's own `۱ ساعت` and `ساعت مخکې` (hours ago) say it. */
const PASHTO_HOUR = (minus: string) => ({
  one: { positive: '{n} ساعت', negative: `${minus}{n} ساعت` },
  other: { positive: '{n} ساعت', negative: `${minus}{n} ساعت` },
});
const ENGLISH_HOUR = (minus: string) => ({
  one: { positive: '{n} h', negative: `${minus}{n} h` },
  other: { positive: '{n} h', negative: `${minus}{n} h` },
});

/** By the CLDR locale the file is named for (LOCALE_META cldr). */
export const CLDR_OVERRIDES: Record<string, CldrOverride[]> = {
  ps: [
    {
      path: ['dates', 'formats', 'weekdayNarrow', '0', 'names'],
      cldr: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
      // The first letter of each weekday's name, Sunday first, as English
      // writes `S M T W T F S`.
      value: ['ي', 'د', 'د', 'څ', 'پ', 'ج', 'ا'],
      reason:
        "CLDR has no single-letter Pashto weekdays, so a date picker's columns read in English (#3154). Provisional until a Pashto translator confirms the letters: Monday and Tuesday share د.",
    },
    {
      path: ['numbers', 'units', 'hour'],
      cldr: ENGLISH_HOUR(`${LRM}-${LRM}`),
      value: PASHTO_HOUR(`${LRM}-${LRM}`),
      reason:
        'CLDR has no short Pashto hour, so a breach duration read "۱ h" (#3154). Provisional until a Pashto translator confirms whether a count of hours takes ساعت or ساعتونه.',
    },
    {
      path: ['latinNumbers', 'units', 'hour'],
      cldr: ENGLISH_HOUR(`${LRM}−`),
      value: PASHTO_HOUR(`${LRM}−`),
      reason: 'As the hour above, for a figure in Latin digits (#3154).',
    },
  ],
};

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const at = (data: unknown, path: string[]): unknown =>
  path.reduce<unknown>(
    (node, key) => (node as Record<string, unknown> | undefined)?.[key],
    data
  );

const put = (data: unknown, path: string[], value: unknown) => {
  const parent = at(data, path.slice(0, -1)) as Record<string, unknown>;
  parent[path.at(-1)!] = value;
};

/**
 * The locale's data from CLDR with its overrides applied. Throws where an
 * override no longer replaces what CLDR has, so the generator stops there.
 */
export const applyCldrOverrides = <T>(tag: string, data: T): T => {
  const out = structuredClone(data);
  for (const { path, cldr, value } of CLDR_OVERRIDES[tag] ?? []) {
    const where = `${tag} ${path.join('.')}`;
    const actual = at(out, path);
    if (same(actual, value))
      throw new Error(
        `${where}: CLDR now has the override's value, so delete the override (cldrOverrides.ts).`
      );
    if (!same(actual, cldr))
      throw new Error(
        `${where}: CLDR has changed under an override, to ${JSON.stringify(actual)}. ` +
          "Check whether it's still needed and update its `cldr` (cldrOverrides.ts)."
      );
    put(out, path, structuredClone(value));
  }
  return out;
};

/** The bundled data as CLDR has it, its overrides put back. */
export const withoutCldrOverrides = <T>(tag: string, data: T): T => {
  const out = structuredClone(data);
  for (const { path, cldr } of CLDR_OVERRIDES[tag] ?? [])
    put(out, path, structuredClone(cldr));
  return out;
};

/** Each override for the locale whose value isn't in its data. */
export const missingCldrOverrides = (tag: string, data: unknown) =>
  (CLDR_OVERRIDES[tag] ?? []).filter(
    ({ path, value }) => !same(at(data, path), value)
  );
