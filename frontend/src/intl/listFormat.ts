import { locale } from './intl';

// A list of things in a sentence, in the active language's own words and
// punctuation (Intl.ListFormat): "Incoterm, Method, and Quote deadline" in
// English, an Arabic comma (،) and و in Arabic. Hard-coded ', ' is English
// punctuation in every language.

const listFormat = (type: Intl.ListFormatType = 'conjunction') =>
  new Intl.ListFormat(locale(), { type, style: 'long' });

/**
 * The items as one list in the active language: "A, B, and C", or with
 * `type: 'disjunction'` "A, B, or C" (a choice of one).
 */
export const formatList = (
  items: readonly string[],
  type: Intl.ListFormatType = 'conjunction'
): string => listFormat(type).format(items);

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
