// The line inside UploadZone that says what it takes — the accepted file types
// and the per-file size cap — built from the same `accept`/`maxSize` the zone
// filters with, so it can't drift from what the zone actually refuses.
import { formatFileSize, formatList, t } from '../../../intl';
import { parseAccept, type PartitionOptions } from './uploadFiles';

const WORD = 'Word';
const EXCEL = 'Excel';
const OPEN_DOCUMENT = 'OpenDocument';

// Accept tokens (lower-cased, as parseAccept gives them) to the name a user
// knows the file by. A family known by one name (Word, Excel, OpenDocument)
// gathers all its extensions and MIME types under it; any other format is its
// own short name. Brand and format names, so nothing here is translated.
const FORMAT_NAMES: Record<string, string> = {
  '.pdf': 'PDF',
  'application/pdf': 'PDF',
  '.doc': WORD,
  '.docx': WORD,
  '.docm': WORD,
  'application/msword': WORD,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    WORD,
  'application/vnd.ms-word.document.macroenabled.12': WORD,
  '.xls': EXCEL,
  '.xlsx': EXCEL,
  '.xlsm': EXCEL,
  'application/vnd.ms-excel': EXCEL,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': EXCEL,
  'application/vnd.ms-excel.sheet.macroenabled.12': EXCEL,
  '.csv': 'CSV',
  'text/csv': 'CSV',
  '.txt': 'TXT',
  'text/plain': 'TXT',
  '.odt': OPEN_DOCUMENT,
  '.ods': OPEN_DOCUMENT,
  '.odp': OPEN_DOCUMENT,
  'application/vnd.oasis.opendocument.text': OPEN_DOCUMENT,
  'application/vnd.oasis.opendocument.spreadsheet': OPEN_DOCUMENT,
  'application/vnd.oasis.opendocument.presentation': OPEN_DOCUMENT,
  '.json': 'JSON',
  'application/json': 'JSON',
  '.jpg': 'JPEG',
  '.jpeg': 'JPEG',
  'image/jpeg': 'JPEG',
  '.png': 'PNG',
  'image/png': 'PNG',
  '.webp': 'WebP',
  'image/webp': 'WebP',
  '.gif': 'GIF',
  'image/gif': 'GIF',
  '.svg': 'SVG',
  'image/svg+xml': 'SVG',
};

/**
 * The accepted types as names, in accept-list order, each name once. An
 * extension with no name of its own shows as itself in capitals (`.zip` →
 * ZIP). A MIME type with no name, or a `type/*` wildcard, can't be put to the
 * user truthfully, so then no list is given at all (`[]`) rather than a short
 * one that leaves an accepted type out. No accept list, no names.
 */
export const acceptedTypeNames = (accept?: string): string[] => {
  const names: string[] = [];
  for (const token of parseAccept(accept)) {
    const name =
      FORMAT_NAMES[token] ??
      (token.startsWith('.') ? token.slice(1).toUpperCase() : undefined);
    if (name === undefined) return [];
    if (!names.includes(name)) names.push(name);
  }
  return names;
};

/**
 * The zone's hint, e.g. "PDF, Word or Excel · up to 50.0 MB each". Says only
 * what it knows: the types part needs an accept list it can name, the size
 * part a `maxSize`; with neither there is no hint (undefined). "each" only
 * where the zone takes several files, so a one-file zone's cap doesn't read
 * as a total.
 */
export const uploadHint = ({
  accept,
  maxSize,
  multiple = true,
}: PartitionOptions & { multiple?: boolean }): string | undefined => {
  const names = acceptedTypeNames(accept);
  const types = names.length > 0 ? formatList(names, 'disjunction') : '';
  const size = formatFileSize(maxSize);
  if (!size) return types || undefined;
  if (types)
    return multiple
      ? t('messages.upload-hint-types-size-each', { types, maxSize: size })
      : t('messages.upload-hint-types-size', { types, maxSize: size });
  return multiple
    ? t('messages.upload-hint-size-each', { maxSize: size })
    : t('messages.upload-hint-size', { maxSize: size });
};
