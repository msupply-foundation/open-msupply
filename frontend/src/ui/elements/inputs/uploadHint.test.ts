import { afterEach, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { acceptedTypeNames, uploadHint } from './uploadHint';

setDictionaries({ en: commonEn });
setLocale('en');

afterEach(() => setLocale('en'));

describe('acceptedTypeNames', () => {
  it('names each family once, in accept-list order', () => {
    expect(
      acceptedTypeNames(
        '.pdf,.docx,.xlsx,.csv,.txt,.odt,.ods,.jpeg,.jpg,.png,.webp'
      )
    ).toEqual([
      'PDF',
      'Word',
      'Excel',
      'CSV',
      'TXT',
      'OpenDocument',
      'JPEG',
      'PNG',
      'WebP',
    ]);
  });

  it('folds the older and macro-enabled Office extensions into Word and Excel', () => {
    expect(acceptedTypeNames('.doc,.docx,.docm,.xls,.xlsx,.xlsm')).toEqual([
      'Word',
      'Excel',
    ]);
  });

  it('names a MIME type and its extension as one', () => {
    expect(acceptedTypeNames('.csv,text/csv')).toEqual(['CSV']);
    expect(
      acceptedTypeNames(
        'image/png,.png,image/jpeg,.jpg,.jpeg,image/gif,.gif,image/svg+xml,.svg'
      )
    ).toEqual(['PNG', 'JPEG', 'GIF', 'SVG']);
  });

  it('matches tokens whatever their case or spacing', () => {
    expect(acceptedTypeNames(' .PDF , Application/JSON ')).toEqual([
      'PDF',
      'JSON',
    ]);
  });

  it('shows an extension it has no name for as itself, in capitals', () => {
    expect(acceptedTypeNames('.pdf,.zip')).toEqual(['PDF', 'ZIP']);
  });

  it('gives no list when a MIME type or wildcard has no name', () => {
    expect(acceptedTypeNames('.pdf,image/*')).toEqual([]);
    expect(acceptedTypeNames('.pdf,application/x-unknown')).toEqual([]);
  });

  it('gives no list without an accept list', () => {
    expect(acceptedTypeNames(undefined)).toEqual([]);
    expect(acceptedTypeNames('')).toEqual([]);
  });
});

describe('uploadHint', () => {
  it('names the types and the per-file cap', () => {
    expect(
      uploadHint({
        accept: '.pdf,.docx,.xlsx,.csv,.txt,.odt,.ods,.jpeg,.jpg,.png,.webp',
        maxSize: 50 * 1024 * 1024,
      })
    ).toBe(
      'PDF, Word, Excel, CSV, TXT, OpenDocument, JPEG, PNG, or WebP · up to 50.0 MB each'
    );
  });

  it('drops "each" for a one-file zone', () => {
    expect(
      uploadHint({ accept: '.png,.svg', maxSize: 250 * 1024, multiple: false })
    ).toBe('PNG or SVG · up to 250 KB');
  });

  it('gives the size alone without an accept list', () => {
    expect(uploadHint({ maxSize: 50 * 1024 * 1024 })).toBe(
      'Up to 50.0 MB each'
    );
    expect(uploadHint({ maxSize: 50 * 1024 * 1024, multiple: false })).toBe(
      'Up to 50.0 MB'
    );
  });

  it('gives the types alone without a cap', () => {
    expect(uploadHint({ accept: '.csv,text/csv' })).toBe('CSV');
    expect(uploadHint({ accept: '.csv,.xlsx' })).toBe('CSV or Excel');
  });

  it('gives no hint when it knows neither', () => {
    expect(uploadHint({})).toBeUndefined();
    expect(uploadHint({ accept: 'image/*' })).toBeUndefined();
  });

  it("joins the list the way the user's language does", () => {
    setLocale('fr');
    expect(uploadHint({ accept: '.pdf,.docx,.xlsx' })).toBe(
      'PDF, Word ou Excel'
    );
  });
});
