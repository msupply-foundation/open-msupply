import { describe, expect, it } from 'vitest';
import {
  partitionFiles,
  type FileLike,
} from '@/ui/elements/inputs/uploadFiles';
import { ACCEPT, MAX_FILE_BYTES } from './documentUploads';

// Anchors: spec/internal-orders/cases/OMS-REG-REPL-14 .3 — an unlisted type is
// refused by name while the acceptable files still upload; the accepted-type
// list is spec/internal-orders/rules.md § documents.

const file = (name: string, type = ''): FileLike => ({ name, type, size: 10 });

const accepts = (name: string, type = ''): boolean =>
  partitionFiles([file(name, type)], {
    accept: ACCEPT,
    maxSize: MAX_FILE_BYTES,
  }).accepted.length === 1;

describe('ACCEPT', () => {
  it.each([
    'notes.pdf',
    'letter.doc',
    'letter.docx',
    'criteria.docm',
    'budget.xls',
    'budget.xlsx',
    'pricing.xlsm',
    'lines.csv',
    'readme.txt',
    'letter.odt',
    'budget.ods',
    'scan.jpeg',
    'scan.jpg',
    'scan.png',
    'scan.webp',
  ])('accepts %s', name => {
    expect(accepts(name)).toBe(true);
  });

  it.each(['LETTER.DOC', 'Criteria.DOCM', 'BUDGET.XLS', 'Pricing.XLSM'])(
    'accepts the Office types in any letter case (%s)',
    name => {
      expect(accepts(name)).toBe(true);
    }
  );

  it.each(['archive.zip', 'setup.exe', 'slides.pptx', 'macro.dotm'])(
    'refuses an unlisted type (%s)',
    name => {
      expect(accepts(name)).toBe(false);
    }
  );

  // rules.md § documents: judged by extension OR declared type.
  it('accepts a photo on its declared type when its extension is unlisted', () => {
    expect(accepts('photo.jfif', 'image/jpeg')).toBe(true);
  });

  it.each([
    ['lines.csv', 'application/vnd.ms-excel'],
    ['export', 'text/csv'],
  ])('accepts a CSV reported with a listed type (%s as %s)', (name, type) => {
    expect(accepts(name, type)).toBe(true);
  });

  it.each([
    'application/msword',
    'application/vnd.ms-word.document.macroEnabled.12',
    'application/vnd.ms-excel',
    'application/vnd.ms-excel.sheet.macroEnabled.12',
  ])('accepts the new Office types on declared type alone (%s)', type => {
    expect(accepts('upload.bin', type)).toBe(true);
  });

  it('matches a declared type in any letter case (browsers report it lower-cased)', () => {
    expect(
      accepts('upload.bin', 'application/vnd.ms-excel.sheet.macroenabled.12')
    ).toBe(true);
  });

  it.each([
    ['archive.zip', 'application/zip'],
    [
      'slides.pptx',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ],
    ['setup', 'application/octet-stream'],
  ])(
    'refuses a file with neither a listed extension nor a listed type (%s as %s)',
    (name, type) => {
      expect(accepts(name, type)).toBe(false);
    }
  );
});
