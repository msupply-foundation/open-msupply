import { locale } from './intl';
import { LOCALE_META } from './locales';

// A list of words joined the way the language joins them ("A, B or C"), via
// the platform Intl.ListFormat — no dependency. Keyed on the bare language of
// the number locale, as plural.ts is, so Dari and Pashto join as Persian and
// a language Intl has no list data for falls back to English. English joins
// as British English, with no comma before the last word, as the catalogue's
// own lists are written ("PNG, JPEG, GIF or SVG").
const cache = new Map<string, Intl.ListFormat>();

export const formatList = (
  items: readonly string[],
  type: Intl.ListFormatType = 'conjunction'
): string => {
  const current = locale();
  const language = LOCALE_META[current].numberLocale.split('-')[0] ?? current;
  const tag = language === 'en' ? 'en-GB' : language;
  const key = `${tag}|${type}`;
  let format = cache.get(key);
  if (!format) {
    format = new Intl.ListFormat(tag, { type });
    cache.set(key, format);
  }
  return format.format(items);
};
