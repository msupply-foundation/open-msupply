// What the documents panel says when its upload zone refuses a file: each
// refused file with its reason, and what the zone takes — the accepted file
// types and the per-file size cap — built from the same `accept`/`maxSize` the
// zone filters with, so it can't drift from what the zone actually refuses.
import { formatFileSize, formatList, t } from '../../../intl';
import {
  parseAccept,
  tooLargeMessage,
  type FileLike,
  type FileRejection,
  type PartitionOptions,
} from '../inputs/uploadFiles';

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
 * Why one file was refused, naming it: not an accepted type, or over the cap
 * (the app's shared `tooLargeMessage`). A size refusal only arises where there
 * is a cap; without one it falls back to the file's own size.
 */
export const refusalReason = (
  rejection: FileRejection<FileLike>,
  maxSize?: number
): string =>
  rejection.reason === 'size'
    ? tooLargeMessage(rejection.file.name, maxSize ?? rejection.file.size)
    : t('error.file-type-not-supported', { filename: rejection.file.name });

/**
 * What the zone takes, as one sentence, e.g. "You can upload PDF, Word or
 * Excel files, up to 50.0 MB each." The types need a list that can be named in
 * full (`acceptedTypeNames`); without one only the cap is given, and with
 * neither there is nothing to say (undefined).
 */
export const acceptedFilesText = ({
  accept,
  maxSize,
}: PartitionOptions): string | undefined => {
  const names = acceptedTypeNames(accept);
  const types = names.length > 0 ? formatList(names, 'disjunction') : undefined;
  const size = maxSize === undefined ? undefined : formatFileSize(maxSize);
  if (types && size)
    return t('messages.document-upload-accepts-types-and-size', {
      types,
      maxSize: size,
    });
  if (types) return t('messages.document-upload-accepts-types', { types });
  if (size)
    return t('messages.document-upload-accepts-size', { maxSize: size });
  return undefined;
};
