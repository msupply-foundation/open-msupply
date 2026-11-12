import { afterEach, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  acceptedTypeNames,
  documentUploadHint,
  sizeCapLabel,
} from './documentUploadHint';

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

describe('sizeCapLabel', () => {
  it('writes the cap as the logo editor does, with no space or decimal', () => {
    expect(sizeCapLabel(50 * 1024 * 1024)).toBe('50MB');
    expect(sizeCapLabel(250 * 1024)).toBe('250KB');
  });

  it('falls back to whole kilobytes, rounded down, for a part megabyte', () => {
    expect(sizeCapLabel(1.5 * 1024 * 1024)).toBe('1536KB');
    expect(sizeCapLabel(1024 * 1024 + 1)).toBe('1024KB');
  });

  it('gives bytes under a kilobyte', () => {
    expect(sizeCapLabel(500)).toBe('500B');
  });
});

describe('documentUploadHint', () => {
  it('names the types and the per-file cap', () => {
    expect(
      documentUploadHint({
        accept: '.pdf,.docx,.xlsx,.csv,.txt,.odt,.ods,.jpeg,.jpg,.png,.webp',
        maxSize: 50 * 1024 * 1024,
      })
    ).toBe(
      'PDF, Word, Excel, CSV, TXT, OpenDocument, JPEG, PNG or WebP, up to 50MB'
    );
  });

  it('reads the same once the MIME types join the extensions', () => {
    // Every MIME type the documents accept list may carry beside its
    // extensions: one without a name would drop the whole line.
    const mimeTypes = [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-word.document.macroEnabled.12',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel.sheet.macroEnabled.12',
      'text/csv',
      'text/plain',
      'application/vnd.oasis.opendocument.text',
      'application/vnd.oasis.opendocument.spreadsheet',
      'image/jpeg',
      'image/png',
      'image/webp',
    ].join(',');
    const extensions =
      '.pdf,.doc,.docx,.docm,.xls,.xlsx,.xlsm,.csv,.txt,.odt,.ods,.jpeg,.jpg,.png,.webp';
    const line =
      'PDF, Word, Excel, CSV, TXT, OpenDocument, JPEG, PNG or WebP, up to 50MB';
    expect(
      documentUploadHint({
        accept: `${extensions},${mimeTypes}`,
        maxSize: 50 * 1024 * 1024,
      })
    ).toBe(line);
    expect(
      documentUploadHint({ accept: mimeTypes, maxSize: 50 * 1024 * 1024 })
    ).toBe(line);
  });

  it('gives the types alone without a cap', () => {
    expect(documentUploadHint({ accept: '.csv,text/csv' })).toBe('CSV');
    expect(documentUploadHint({ accept: '.csv,.xlsx' })).toBe('CSV or Excel');
  });

  it('gives no line without a type list it can name', () => {
    expect(documentUploadHint({})).toBeUndefined();
    expect(documentUploadHint({ maxSize: 50 * 1024 * 1024 })).toBeUndefined();
    expect(
      documentUploadHint({ accept: 'image/*', maxSize: 1024 })
    ).toBeUndefined();
  });

  it("joins the list the way the user's language does", () => {
    setLocale('fr');
    expect(documentUploadHint({ accept: '.pdf,.docx,.xlsx' })).toBe(
      'PDF, Word ou Excel'
    );
  });
});
