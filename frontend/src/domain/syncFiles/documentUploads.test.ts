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

const accepts = (name: string): boolean =>
  partitionFiles([file(name)], { accept: ACCEPT, maxSize: MAX_FILE_BYTES })
    .accepted.length === 1;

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
});
