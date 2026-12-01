import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CldrData } from './cldrFormats';
import { LOCALE_META, SUPPORTED_LOCALES } from './locales';

const BUNDLED: Record<string, CldrData> = Object.fromEntries(
  Object.entries(
    import.meta.glob<CldrData>('./cldr-data/*.json', {
      eager: true,
      import: 'default',
    })
  ).map(([path, data]) => [
    path.slice('./cldr-data/'.length, -'.json'.length),
    data,
  ])
);

describe('the bundled data covers every language', () => {
  it.each(SUPPORTED_LOCALES)('%s', locale => {
    expect(Object.keys(BUNDLED)).toContain(LOCALE_META[locale].cldr);
  });

  // One CLDR across the languages: a file regenerated on its own on another
  // Node would write its dates by different rules from the rest.
  it('all from one CLDR version', () => {
    expect(new Set(Object.values(BUNDLED).map(d => d.cldr)).size).toBe(1);
  });
});

describe('loadCldrData', () => {
  afterEach(() => vi.resetModules());

  // A language's data arrives with its dictionary; until then English
  // stands in, rather than nothing.
  it('formats from English until the language has loaded, then from its own', async () => {
    vi.resetModules();
    const fresh = await import('./cldr');
    expect(fresh.cldrData('lo')).toEqual(BUNDLED['en-GB']);
    await fresh.loadCldrData('lo');
    expect(fresh.cldrData('lo')).toEqual(BUNDLED.lo);
  });
});
