import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio, parseColour } from '../branding/customTheme';

/*
 * The colour pairs the app draws text with, held to WCAG AA's 4.5:1 (SC
 * 1.4.3) in the stock palette. The accessibility scans check the screens they
 * visit, in the light theme only; this checks the tokens themselves, in both
 * themes, so a palette change that would fail AA fails here first (#3221).
 */

const css = readFileSync('src/ui/styles/tokens.css', 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  ''
);
const read = (block: string) =>
  new Map(
    [...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(m => [
      m[1],
      m[2].trim(),
    ])
  );
const light = read(/:root\s*\{([^}]*)\}/.exec(css)![1]);
const dark = new Map([
  ...light,
  ...read(/:root\[data-theme='dark'\]\s*\{([^}]*)\}/.exec(css)![1]),
]);

/** A token's colour, following var() aliases. */
const colour = (tokens: Map<string, string>, name: string): string => {
  let value = tokens.get(name);
  for (let hops = 0; value?.startsWith('var('); hops++) {
    if (hops > 5) throw new Error(`${name}: alias loop`);
    value = tokens.get(/var\((--[\w-]+)\)/.exec(value)![1]);
  }
  if (!value) throw new Error(`${name} is not in tokens.css`);
  return value;
};

const ratio = (tokens: Map<string, string>, ink: string, ground: string) =>
  contrastRatio(
    parseColour(colour(tokens, ink))!,
    parseColour(colour(tokens, ground))!
  );

// [text, background] — in both themes.
const BOTH: [string, string][] = [
  // White text on the brand and action fills: buttons, the central-server
  // footer bar, a selected date.
  ['--primary-contrast', '--primary-fill'],
  ['--primary-contrast', '--primary-fill-hover'],
  ['--primary-contrast', '--secondary-fill'],
  ['--primary-contrast', '--secondary-fill-hover'],
  // The brand and action colours as text: selected tabs, links, the current
  // status step.
  ['--primary-text', '--bg-white'],
  ['--primary-text', '--surface-raised'],
  ['--secondary-text', '--bg-white'],
  ['--secondary-text', '--surface-raised'],
  // Muted ink: hints, placeholders, empty-state messages.
  ['--gray-main', '--bg-white'],
];

// [text, background] — light only, where the scans found them failing.
const LIGHT: [string, string][] = [
  ['--gray-main', '--bg-drawer'], // the footer bar
  ['--gray-main', '--bg-toolbar'],
  ['--primary-contrast', '--gray-main'], // a New status chip
  ['--primary-text', '--header-bg'], // a selected tab
  ['--error-main', '--bg-white'], // an error message
];

describe('#3221 — text colours reach 4.5:1 on their backgrounds', () => {
  for (const [ink, ground] of BOTH) {
    for (const [mode, tokens] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      it(`${ink} on ${ground} (${mode})`, () => {
        expect(ratio(tokens, ink, ground)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  for (const [ink, ground] of LIGHT) {
    it(`${ink} on ${ground} (light)`, () => {
      expect(ratio(light, ink, ground)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
