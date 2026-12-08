import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from './intl';
import { formatList, listSeparators } from './listFormat';

describe('lists in a sentence', () => {
  afterEach(() => setLocale('en'));

  it("joins a list in the language's own words", () => {
    setLocale('en');
    expect(formatList(['Incoterm', 'Method', 'Quote deadline'])).toBe(
      'Incoterm, Method, and Quote deadline'
    );
    expect(formatList(['Incoterm'])).toBe('Incoterm');
  });

  it('joins a choice of one with "or"', () => {
    setLocale('en');
    expect(formatList(['PDF', 'Word', 'Excel'], 'disjunction')).toBe(
      'PDF, Word, or Excel'
    );
    setLocale('fr');
    expect(formatList(['PDF', 'Word', 'Excel'], 'disjunction')).toBe(
      'PDF, Word ou Excel'
    );
  });

  it('gives the words before each item, none before the first', () => {
    setLocale('en');
    expect(listSeparators(1)).toEqual(['']);
    expect(listSeparators(2)).toEqual(['', ' and ']);
    expect(listSeparators(3)).toEqual(['', ', ', ', and ']);
    expect(listSeparators(0)).toEqual([]);
  });

  it('joins as Persian in Dari, with its own "or"', () => {
    // Dari's code (prs) has list data of its own only as Persian (fa-AF).
    setLocale('prs');
    const list = formatList(['PDF', 'Word', 'Excel'], 'disjunction');
    expect(list).toContain('یا');
    expect(list).not.toContain(', ');
  });

  it('uses the Arabic comma, not the English one, in Arabic', () => {
    setLocale('ar');
    const separators = listSeparators(3);
    expect(separators).toHaveLength(3);
    expect(separators.join('')).not.toContain(', ');
  });
});
