import { locale } from './intl';

// A list of things in a sentence, in the active language's own words and
// punctuation (Intl.ListFormat, conjunction): "Incoterm, Method and Quote
// deadline" in English, an Arabic comma (،) and و in Arabic. Hard-coded ', '
// is English punctuation in every language.

const listFormat = () =>
  new Intl.ListFormat(locale(), { type: 'conjunction', style: 'long' });

/** The items as one list in the active language ("A, B and C"). */
export const formatList = (items: readonly string[]): string =>
  listFormat().format(items);

/**
 * The words between a list's items in the active language, for a list whose
 * items aren't plain text (links in a sentence): `separators[i]` goes before
 * item `i`, so `separators[0]` is ''.
 */
export const listSeparators = (count: number): string[] => {
  const separators: string[] = [];
  let pending = '';
  for (const part of listFormat().formatToParts(
    Array.from({ length: count }, (_, index) => String(index))
  )) {
    if (part.type === 'literal') {
      pending += part.value;
    } else {
      separators.push(pending);
      pending = '';
    }
  }
  return separators;
};
