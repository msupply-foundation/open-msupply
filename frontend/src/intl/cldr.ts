/*
 * The CLDR data each language formats its dates, times and numbers from,
 * bundled in ./cldr-data/ rather than read from the browser (why:
 * cldrFormats.ts). English (British) ships with the app, as the language
 * every other falls back to; the rest load with their dictionary
 * (changeLanguage → loadLocaleAssets), one small chunk each, so nobody
 * downloads a language they don't read in.
 */
import { createSignal } from 'solid-js';
import { LOCALE_META, type SupportedLocale } from './locales';
import type { CldrData } from './cldrFormats';
import english from './cldr-data/en-GB.json';

const ENGLISH = english as unknown as CldrData;

const LOADERS = import.meta.glob<CldrData>(
  ['./cldr-data/*.json', '!./cldr-data/en-GB.json'],
  { import: 'default' }
);

// A signal (not a plain map), in the module's plain-signal style, so a
// screen that formatted from the English stand-in re-renders when a retried
// load lands — the locale itself hasn't changed, so nothing else would tell it.
const [loaded, setLoaded] = createSignal<ReadonlyMap<string, CldrData>>(
  new Map([['en-GB', ENGLISH]])
);

const remember = (tag: string, data: CldrData) =>
  setLoaded(previous => new Map(previous).set(tag, data));

const loaderFor = (tag: string) => LOADERS[`./cldr-data/${tag}.json`];

// Loads in flight, so a second caller waits on the first rather than
// fetching again; and when each language last failed, for the retry below.
const inFlight = new Map<string, Promise<void>>();
const failedAt = new Map<string, number>();
const RETRY_AFTER_MS = 30_000;

/**
 * Make a language's CLDR data resident. Awaited before the locale signal
 * flips (changeLanguage), so nothing renders against missing data. Never
 * throws: a failed load leaves English standing in, and cldrData tries again.
 */
export const loadCldrData = (locale: SupportedLocale): Promise<void> => {
  const tag = LOCALE_META[locale].cldr;
  const load = loaderFor(tag);
  if (loaded().has(tag) || !load) return Promise.resolve();
  let pending = inFlight.get(tag);
  if (!pending) {
    pending = load()
      .then(data => {
        remember(tag, data);
        failedAt.delete(tag);
      })
      .catch(() => {
        failedAt.set(tag, Date.now());
      })
      .finally(() => inFlight.delete(tag));
    inFlight.set(tag, pending);
  }
  return pending;
};

/** Every language's data, for tests that format in several. */
export const loadAllCldrData = async (): Promise<void> => {
  for (const [path, load] of Object.entries(LOADERS))
    remember(path.slice('./cldr-data/'.length, -'.json'.length), await load());
};

/**
 * The data a language formats from; English until its own has loaded. If its
 * load failed (a network blip at startup, with the dictionary already in the
 * cache), reading it tries again, at most every 30 seconds: otherwise the
 * session would show the language's text with English separators, and a
 * French number field would read "1,5" as 15.
 */
export const cldrData = (locale: SupportedLocale): CldrData => {
  const tag = LOCALE_META[locale].cldr;
  const data = loaded().get(tag);
  if (data) return data;
  const failed = failedAt.get(tag);
  if (failed !== undefined && Date.now() - failed > RETRY_AFTER_MS)
    void loadCldrData(locale);
  return ENGLISH;
};

/** The CLDR locale a language formats in (LOCALE_META). */
export const cldrTag = (locale: SupportedLocale): string =>
  LOCALE_META[locale].cldr;

/** `n` in `digits`, zero-padded to `width` */
export const writeNumber = (n: number, digits: string, width = 1): string =>
  String(n)
    .padStart(width, '0')
    .replace(/[0-9]/g, d => digits[Number(d)]);
