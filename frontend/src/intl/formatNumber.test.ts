import { describe, expect, it, vi } from 'vitest';
import { formatNumber, getNumberSymbols, parseNumber } from './formatNumber';

describe('formatNumber', () => {
  it('formats with the explicit locale override', () => {
    expect(formatNumber(1234.5, { locale: 'en' })).toBe('1,234.5');
    expect(formatNumber(1234.5, { locale: 'fr' })).toBe('1\u202f234,5');
  });

  it('renders Arabic-Indic digits for ar', () => {
    expect(formatNumber(123, { locale: 'ar' })).toBe('١٢٣');
  });

  it('renders extended-Arabic digits for Dari and Pashto', () => {
    expect(formatNumber(123, { locale: 'prs' })).toBe('۱۲۳');
    expect(formatNumber(123, { locale: 'ps' })).toBe('۱۲۳');
  });

  // CLDR has no short Pashto hour, so a breach duration read `۱ h`
  // (OMS-REG-I18N-01.43, #3154).
  it('writes a Pashto hour in Pashto, in either digits', () => {
    const hour = { style: 'unit', unit: 'hour', unitDisplay: 'short' } as const;
    expect(formatNumber(1, { locale: 'ps', ...hour })).toBe('۱ ساعت');
    expect(formatNumber(20, { locale: 'ps', ...hour })).toBe('۲۰ ساعت');
    expect(
      formatNumber(20, { locale: 'ps', ...hour, numberingSystem: 'latn' })
    ).toBe('20 ساعت');
    expect(formatNumber(20, { locale: 'prs', ...hour })).toBe('۲۰ ساعت');
  });

  /*
   * Lao writes a dot between thousands and a comma before decimals, on every
   * device: desktop Chrome carries no Lao number data and wrote `1,234.5`,
   * while the same site's Android tablets wrote `1.234,5` (OMS-REG-I18N-01.41).
   */
  it('writes Lao numbers in Lao separators, whatever the browser carries', () => {
    expect(formatNumber(1234.5, { locale: 'lo' })).toBe('1.234,5');
    expect(getNumberSymbols('lo')).toEqual({
      decimal: ',',
      group: '.',
      minusSign: '-',
    });
  });

  it('groups as the language does: Spanish waits for five digits', () => {
    expect(formatNumber(1234, { locale: 'es' })).toBe('1234');
    expect(formatNumber(12345, { locale: 'es' })).toBe('12.345');
    expect(formatNumber(1234, { locale: 'es', useGrouping: true })).toBe(
      '1.234'
    );
  });

  it('writes Latin digits for a file or label, with their own signs', () => {
    expect(
      formatNumber(-1234.5, { locale: 'ar', numberingSystem: 'latn' })
    ).toBe('\u200e-1,234.5');
  });

  it('writes a measure and a percentage in the language', () => {
    expect(
      formatNumber(3, {
        locale: 'ru',
        style: 'unit',
        unit: 'day',
        unitDisplay: 'short',
      })
    ).toBe('3 дн.');
    expect(formatNumber(0.256, { locale: 'fr', style: 'percent' })).toBe(
      '25,6\u00a0%'
    );
  });

  // The plugin SDK's formatNumber took any Intl options before the data was
  // bundled; a plugin passing a unit the data doesn't carry shows the bare
  // number rather than breaking its screen.
  it('writes a unit the data lacks as the bare number', () => {
    expect(
      formatNumber(5, {
        locale: 'en',
        style: 'unit',
        unit: 'kilogram' as never,
      })
    ).toBe('5');
  });

  it('returns empty string for nullish', () => {
    expect(formatNumber(undefined, { locale: 'en' })).toBe('');
    expect(formatNumber(null, { locale: 'en' })).toBe('');
  });

  it('raises max fraction digits to min when needed', () => {
    expect(
      formatNumber(1, {
        locale: 'en',
        minimumFractionDigits: 2,
        maximumFractionDigits: 0,
      })
    ).toBe('1.00');
  });
});

// Constructing an Intl.NumberFormat is expensive enough to dominate a long
// list's render (numberParts.ts › arithmeticFor), so the reuse is a behaviour
// worth holding: this breaks if a refactor reintroduces per-call construction.
describe('formatter reuse', () => {
  it('constructs one formatter per option shape, whatever the key order', () => {
    const Real = Intl.NumberFormat;
    const constructed = vi
      .spyOn(Intl, 'NumberFormat')
      .mockImplementation(
        (...args: ConstructorParameters<typeof Real>) => new Real(...args)
      );
    try {
      for (let i = 0; i < 50; i++) {
        formatNumber(i, {
          locale: 'en',
          minimumFractionDigits: 1,
          maximumFractionDigits: 7,
        });
        formatNumber(i, {
          locale: 'fr',
          maximumFractionDigits: 7,
          minimumFractionDigits: 1,
        });
      }
      expect(constructed.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      constructed.mockRestore();
    }
  });
});

describe('parseNumber', () => {
  it('parses Latin-digit strings with grouping', () => {
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('-42')).toBe(-42);
  });

  it('parses Arabic-Indic digits back to a Number', () => {
    expect(parseNumber('١٢٣')).toBe(123);
  });

  it('parses extended-Arabic digits back to a Number', () => {
    // What Dari/Pashto number fields hand back — a different code block from
    // the Arabic-Indic set above.
    expect(parseNumber('۱۲۳')).toBe(123);
  });

  it('returns NaN for empty input', () => {
    expect(Number.isNaN(parseNumber(''))).toBe(true);
  });
});

describe('formatNumber is a plain formatter', () => {
  // Display rounding and its mark live in numberDisplay; a bare call shows the
  // value in full (float dust capped) and appends nothing.
  it('shows a bare call in full, unmarked', () => {
    expect(formatNumber(23.333333, { locale: 'en' })).toBe('23.333333');
    expect(formatNumber(0.1 + 0.2, { locale: 'en' })).toBe('0.3');
    expect(formatNumber(1234, { locale: 'en' })).toBe('1,234');
  });
});
