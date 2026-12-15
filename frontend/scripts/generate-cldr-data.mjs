#!/usr/bin/env node
/*
 * Writes src/intl/cldr-data/<tag>.json: the CLDR data the app formats dates,
 * times and numbers from, for one locale. Bundled rather than read from the
 * browser, whose CLDR varies by browser and version (see
 * src/intl/cldrFormats.ts).
 *
 * Read off Node's own Intl, which carries full ICU, for exactly the forms in
 * src/intl/cldrFormats.ts, so a form added there means running this again,
 * then `pnpm test:cldr` to check the renderer writes what Intl does. Where
 * CLDR falls short for a language, src/intl/cldrOverrides.ts says what to
 * write instead, and it's applied on top here:
 *
 *   node scripts/generate-cldr-data.mjs          (every bundled locale)
 *   node scripts/generate-cldr-data.mjs km       (add one)
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DATE_FORMATS,
  NUMBER_UNITS,
  RELATIVE_UNITS,
} from '../src/intl/cldrFormats.ts';
import { applyCldrOverrides } from '../src/intl/cldrOverrides.ts';

const frontend = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(frontend, 'src/intl/cldr-data');
mkdirSync(outDir, { recursive: true });

const tags = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(outDir)
      .filter(f => f.endsWith('.json'))
      .map(f => f.slice(0, -'.json'.length));
if (!tags.length) {
  console.error('No locale given and none bundled yet: name one, e.g. `lo`.');
  process.exit(1);
}

const fail = message => {
  throw new Error(message);
};

/**
 * formatToParts, with the literal text as format() writes it. ICU's two can
 * disagree on a space (Russian "январь 2026 г." takes a narrow no-break space
 * in parts and a plain one in the string), and the string is what a browser
 * shows.
 */
const textParts = (format, value) => {
  const parts = format.formatToParts(value);
  const whole = format.format(value);
  if (parts.map(p => p.value).join('') === whole) return parts;
  const out = [];
  let pos = 0;
  for (const part of parts) {
    if (part.type === 'literal') continue;
    const at = whole.indexOf(part.value, pos);
    if (at === -1) fail(`"${part.value}" isn't in "${whole}"`);
    if (at > pos) out.push({ type: 'literal', value: whole.slice(pos, at) });
    out.push(part);
    pos = at + part.value.length;
  }
  if (pos < whole.length)
    out.push({ type: 'literal', value: whole.slice(pos) });
  return out;
};

// A Saturday morning and a Wednesday afternoon: every field differs between
// them, so a part's width and an hour's cycle can be read off the pair.
const MORNING = new Date(2001, 1, 3, 4, 5); // Sat 3 Feb 2001, 04:05
const AFTERNOON = new Date(2011, 10, 23, 16, 45); // Wed 23 Nov 2011, 16:45

/**
 * A count in each plural category the locale has, integers first; `counts`
 * keeps to whole numbers from 1, as "how long ago" does.
 */
const pluralSamples = (tag, counts = false) => {
  const rules = new Intl.PluralRules(tag);
  const candidates = counts
    ? Array.from({ length: 999 }, (_, i) => i + 1)
    : [...Array.from({ length: 1000 }, (_, i) => i), 0.5, 1.5, 2.5];
  return Object.fromEntries(
    rules.resolvedOptions().pluralCategories.flatMap(category => {
      const n = candidates.find(c => rules.select(c) === category);
      return n === undefined ? [] : [[category, n]];
    })
  );
};

const dates = (tag, latin, width) => {
  const formats = {};
  for (const [key, options] of Object.entries(DATE_FORMATS)) {
    const format = new Intl.DateTimeFormat(tag, {
      ...options,
      calendar: 'gregory',
    });
    const parts = date => textParts(format, date);
    const morning = parts(MORNING);
    const afternoon = parts(AFTERNOON);
    // The value of the part at `index` for each date, checking the pattern
    // keeps the same shape: the data is one pattern per form.
    const valuesAt = (index, list) =>
      list.map(date => {
        const p = parts(date);
        if (p.map(x => x.type).join() !== morning.map(x => x.type).join())
          fail(`${tag} ${key}: the pattern changes shape with the date`);
        return p[index].value;
      });
    const months = Array.from({ length: 12 }, (_, m) => new Date(2001, m, 15));
    const week = Array.from({ length: 7 }, (_, d) => new Date(2001, 0, 7 + d));

    formats[key] = morning.map((part, index) => {
      const later = afternoon[index];
      switch (part.type) {
        case 'literal':
          if (later.value !== part.value)
            fail(`${tag} ${key}: a literal changes with the date`);
          return { type: 'literal', value: part.value };
        case 'day':
        case 'minute':
          return { type: part.type, width: width(part.value) };
        case 'year':
          return {
            type: 'year',
            width: latin(part.value).length === 2 ? '2-digit' : 'numeric',
          };
        case 'hour':
          return {
            type: 'hour',
            width: width(part.value),
            cycle: latin(later.value) === '16' ? 'h23' : 'h12',
          };
        case 'month':
          return /^\d+$/.test(latin(part.value))
            ? { type: 'month', width: width(part.value) }
            : { type: 'month', names: valuesAt(index, months) };
        case 'weekday':
          return { type: 'weekday', names: valuesAt(index, week) };
        case 'dayPeriod':
          return { type: 'dayPeriod', names: [part.value, later.value] };
        default:
          return fail(`${tag} ${key}: no support for a "${part.type}" part`);
      }
    });
  }

  const ago = new Intl.RelativeTimeFormat(tag, {
    style: 'narrow',
    numeric: 'always',
  });
  const relative = {};
  for (const unit of RELATIVE_UNITS) {
    relative[unit] = {};
    for (const [category, n] of Object.entries(pluralSamples(tag, true))) {
      const parts = ago.formatToParts(-n, unit);
      const text = list => list.map(p => p.value).join('');
      const first = parts.findIndex(p => p.type !== 'literal');
      const last = parts.findLastIndex(p => p.type !== 'literal');
      // Some languages say a count without its number: Arabic's "a minute
      // ago" and "two minutes ago" are words alone.
      if (first === -1) {
        relative[unit][category] = [text(parts)];
        continue;
      }
      if (parts.slice(first, last + 1).some(p => p.type !== 'integer'))
        fail(`${tag}: "${n} ${unit} ago" isn't a number between two words`);
      relative[unit][category] = [
        text(parts.slice(0, first)),
        text(parts.slice(last + 1)),
      ];
    }
  }

  const yesterday = new Intl.RelativeTimeFormat(tag, {
    style: 'narrow',
    numeric: 'auto',
  }).format(-1, 'day');

  return { formats, relative, yesterday };
};

const NUMBER_PART = new Set(['integer', 'group', 'decimal', 'fraction']);

/** The text around a formatted number, `{n}` and `{c}` in their places. */
const template = parts => {
  let text = '';
  let inNumber = false;
  for (const part of parts) {
    if (NUMBER_PART.has(part.type)) {
      if (!inNumber) text += '{n}';
      inNumber = true;
      continue;
    }
    inNumber = false;
    if (part.type === 'currency') text += '{c}';
    else if (/[{}]/.test(part.value)) fail(`a brace in "${part.value}"`);
    else text += part.value;
  }
  return text;
};

const signed = (options, n, tag) => {
  const format = new Intl.NumberFormat(tag, options);
  return {
    positive: template(textParts(format, n)),
    negative: template(textParts(format, -n)),
  };
};

const numbers = tag => {
  const always = new Intl.NumberFormat(tag, { useGrouping: true });
  const symbols = always.formatToParts(-1234567.5);
  const symbol = type =>
    symbols.find(p => p.type === type)?.value ??
    fail(`${tag}: no ${type} in a number`);

  const groups = always
    .formatToParts(1234567890)
    .filter(p => p.type === 'integer')
    .map(p => p.value.length);
  const grouping = [groups.at(-1), groups.at(-2) ?? groups.at(-1)];
  const auto = new Intl.NumberFormat(tag);
  const minimumGroupingDigits =
    [1, 2, 3, 4].find(k =>
      auto
        .formatToParts(10 ** (grouping[0] + k - 1))
        .some(p => p.type === 'group')
    ) ?? fail(`${tag}: never groups`);

  const currency = (code, currencyDisplay) => ({
    style: 'currency',
    currency: code,
    currencyDisplay,
  });
  const currencies = {};
  for (const code of Intl.supportedValuesOf('currency')) {
    const value = new Intl.NumberFormat(tag, currency(code, 'narrowSymbol'))
      .formatToParts(1)
      .find(p => p.type === 'currency')?.value;
    if (value && value !== code) currencies[code] = value;
  }

  const currencyTemplates = {
    symbol: signed(currency('USD', 'narrowSymbol'), 1234.5, tag),
    letters: signed(currency('XOF', 'code'), 1234.5, tag),
  };
  // As src/intl/numberParts.ts › currencyTemplate chooses: a symbol sits
  // against the number, letters get a space.
  const chosen = symbol => {
    const { positive } = currencyTemplates.symbol;
    const before = positive.indexOf('{c}') < positive.indexOf('{n}');
    const beside = before ? symbol.at(-1) : symbol.at(0);
    return /[\p{S}\p{Z}]/u.test(beside ?? '')
      ? currencyTemplates.symbol
      : currencyTemplates.letters;
  };
  // Where CLDR writes a symbol otherwise (Arabic follows an Arabic-script
  // symbol with a right-to-left mark), its own template.
  const currencyExceptions = {};
  for (const code of Intl.supportedValuesOf('currency'))
    for (const display of ['narrowSymbol', 'code']) {
      const symbol = display === 'code' ? code : (currencies[code] ?? code);
      const actual = signed(currency(code, display), 1234.5, tag);
      const same = t => JSON.stringify(t) === JSON.stringify(actual);
      if (same(chosen(symbol))) continue;
      const known = currencyExceptions[symbol];
      if (known && JSON.stringify(known) !== JSON.stringify(actual))
        fail(`${tag}: "${symbol}" is written two ways`);
      currencyExceptions[symbol] = actual;
    }

  const samples = pluralSamples(tag);
  const units = {};
  for (const unit of NUMBER_UNITS) {
    units[unit] = {};
    for (const [category, n] of Object.entries(samples))
      units[unit][category] = signed(
        {
          style: 'unit',
          unit,
          unitDisplay: 'short',
          // As many decimals as the sample has, so 1.5 reads as 1.5, not 2.
          maximumFractionDigits: 1,
        },
        n === 0 ? 0 : n,
        tag
      );
  }

  return {
    decimal: symbol('decimal'),
    group: symbol('group'),
    minusSign: symbol('minusSign'),
    grouping,
    minimumGroupingDigits,
    plain: signed({}, 1234.5, tag),
    percent: signed({ style: 'percent' }, 0.5, tag),
    currency: currencyTemplates,
    currencyExceptions,
    currencies,
    units,
  };
};

const generate = tag => {
  if (!Intl.DateTimeFormat.supportedLocalesOf([tag]).length)
    fail(`Node has no CLDR data for "${tag}", so there is nothing to bundle.`);

  const plain = new Intl.NumberFormat(tag, { useGrouping: false });
  const digits = Array.from({ length: 10 }, (_, n) => plain.format(n)).join('');
  // A part's digits as Latin, so widths can be read in any numbering system.
  const latin = value =>
    [...value].map(c => (digits.includes(c) ? digits.indexOf(c) : c)).join('');
  const width = value => (/^0\d$/.test(latin(value)) ? '2-digit' : 'numeric');

  const data = {
    // The CLDR it was read from, so every file can be checked to share one.
    cldr: process.versions.cldr,
    digits,
    dates: dates(tag, latin, width),
    numbers: numbers(tag),
    // A figure for a file or a printed label keeps Latin digits, and in
    // Arabic, Dari and Pashto those come with their own signs and separators.
    ...(digits === '0123456789'
      ? {}
      : {
          latinNumbers: (({ currencies: _, ...rest }) => rest)(
            numbers(`${tag.replace(/-u-nu-\w+$/, '')}-u-nu-latn`)
          ),
        }),
  };

  const file = join(outDir, `${tag}.json`);
  writeFileSync(file, JSON.stringify(applyCldrOverrides(tag, data)));
  // In the repo's own style, so a regenerated file passes format:check.
  const prettier = spawnSync(
    join(frontend, 'node_modules/.bin/prettier'),
    ['--config', join(frontend, '.prettierrc'), '--write', file],
    { stdio: 'inherit' }
  );
  if (prettier.status !== 0)
    fail(`prettier couldn't format ${file}: run \`pnpm install\` first`);
  console.log(`wrote ${file}`);
};

for (const tag of tags) generate(tag);
