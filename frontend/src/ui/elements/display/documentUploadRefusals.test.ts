import { afterEach, describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  acceptedFilesText,
  acceptedTypeNames,
  refusalReason,
  sizeCapLabel,
} from './documentUploadRefusals';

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

describe('acceptedFilesText', () => {
  const MB50 = 50 * 1024 * 1024;

  it('names the types and the per-file cap', () => {
    expect(
      acceptedFilesText({
        accept: '.pdf,.docx,.xlsx,.csv,.txt,.odt,.ods,.jpeg,.jpg,.png,.webp',
        maxSize: MB50,
      })
    ).toBe(
      'You can upload PDF, Word, Excel, CSV, TXT, OpenDocument, JPEG, PNG or WebP files, up to 50MB each.'
    );
  });

  it('reads the same once the MIME types join the extensions', () => {
    // Every MIME type the documents accept list may carry beside its
    // extensions: one without a name would drop the types from the sentence.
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
    const sentence =
      'You can upload PDF, Word, Excel, CSV, TXT, OpenDocument, JPEG, PNG or WebP files, up to 50MB each.';
    expect(
      acceptedFilesText({ accept: `${extensions},${mimeTypes}`, maxSize: MB50 })
    ).toBe(sentence);
    expect(acceptedFilesText({ accept: mimeTypes, maxSize: MB50 })).toBe(
      sentence
    );
  });

  it('gives the types alone without a cap', () => {
    expect(acceptedFilesText({ accept: '.csv,text/csv' })).toBe(
      'You can upload CSV files.'
    );
    expect(acceptedFilesText({ accept: '.csv,.xlsx' })).toBe(
      'You can upload CSV or Excel files.'
    );
  });

  it('gives the cap alone when the types cannot be named', () => {
    expect(acceptedFilesText({ maxSize: MB50 })).toBe(
      'Each file can be up to 50MB.'
    );
    expect(acceptedFilesText({ accept: 'image/*', maxSize: 250 * 1024 })).toBe(
      'Each file can be up to 250KB.'
    );
  });

  it('says nothing with neither a nameable type list nor a cap', () => {
    expect(acceptedFilesText({})).toBeUndefined();
    expect(acceptedFilesText({ accept: 'image/*' })).toBeUndefined();
  });

  it("joins the list the way the user's language does", () => {
    setLocale('fr');
    // Only the English catalogue is loaded here, so the sentence falls back
    // to it; the list inside it is still joined as French joins one.
    expect(acceptedFilesText({ accept: '.pdf,.docx,.xlsx' })).toBe(
      'You can upload PDF, Word ou Excel files.'
    );
  });
});

describe('refusalReason', () => {
  const file = (name: string, size = 10) => ({ name, type: '', size });

  it('names a file of a type the zone does not take', () => {
    expect(refusalReason({ file: file('tool.exe'), reason: 'type' })).toBe(
      "'tool.exe' is not a supported file type"
    );
  });

  it('names an over-size file with the cap, written as the cap is', () => {
    expect(
      refusalReason(
        { file: file('huge.pdf', 51 * 1024 * 1024), reason: 'size' },
        50 * 1024 * 1024
      )
    ).toBe("'huge.pdf' exceeds the maximum file size of 50MB");
  });
});
