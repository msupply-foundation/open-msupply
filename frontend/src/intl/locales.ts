// Supported locales, their metadata, and the typed key set.
//
// LocaleKey is derived from the English source catalog (type-only import, so
// the JSON isn't bundled here). Plural keys in the catalog carry CLDR suffixes
// (`_one`, `_other`, …); we normalise those so the base key
// (`login.failed-attempts`) is also a valid LocaleKey — that's what tPlural is
// called with.
import type commonEn from './locales/en/common.json';

type PluralSuffix = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
type NormalizeKey<K> = K extends `${infer Base}_${PluralSuffix}` ? Base | K : K;

export type LocaleKey = NormalizeKey<keyof typeof commonEn>;

// The runtime shape of a loaded, flattened dictionary. Values are plain strings
// (templates with {{ tokens }}); the primitive's translator reads this record.
export type FlatDict = Partial<Record<string, string>>;

// Every language the app ships, in selector order — alphabetical by romanised
// endonym (عربي, دری, English, Español, Français, …), matching the current app
// so the two front ends offer the same list. The set is fixed: a locale is only
// offered here once it has a catalog under `locales/<code>/`.
export const SUPPORTED_LOCALES = [
  'ar',
  'prs',
  'en',
  'es',
  'fr',
  'fr-DJ',
  'lo',
  'ps',
  'pt',
  'ru',
  'tet',
] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: SupportedLocale = 'en';

export const isSupported = (code: string): code is SupportedLocale =>
  (SUPPORTED_LOCALES as readonly string[]).includes(code);

// Locale metadata. `cldr` names the CLDR locale the language writes its dates,
// times and numbers in, from the data bundled in cldr-data/ (cldr.ts) — and
// so its digits: dates and numbers on one row always share them. `dir` drives
// document.dir. `base` names the locale a regional variant sits on top of: its
// catalog is a thin overlay, and every key it doesn't restate resolves through
// the base before English (see intl.ts → activeDict).
type LocaleMeta = {
  readonly dir: 'ltr' | 'rtl';
  readonly cldr: string;
  readonly base?: SupportedLocale;
};

export const LOCALE_META: Record<SupportedLocale, LocaleMeta> = {
  // Arabic-Indic digits (٠-٩) rather than the Latin ones CLDR now defaults
  // Arabic to.
  ar: { dir: 'rtl', cldr: 'ar-u-nu-arab' },
  // Dari has no CLDR locale of its own; Afghan Persian is the same language.
  prs: { dir: 'rtl', cldr: 'fa-AF' },
  // British: day-first dates and the 24-hour clock, as the app always has.
  en: { dir: 'ltr', cldr: 'en-GB' },
  es: { dir: 'ltr', cldr: 'es' },
  fr: { dir: 'ltr', cldr: 'fr' },
  'fr-DJ': { dir: 'ltr', cldr: 'fr', base: 'fr' },
  lo: { dir: 'ltr', cldr: 'lo' },
  ps: { dir: 'rtl', cldr: 'ps' },
  pt: { dir: 'ltr', cldr: 'pt' },
  ru: { dir: 'ltr', cldr: 'ru' },
  // CLDR has no Tetum; it formats as English.
  tet: { dir: 'ltr', cldr: 'en-GB' },
};

export const isRtl = (locale: SupportedLocale): boolean =>
  LOCALE_META[locale].dir === 'rtl';
