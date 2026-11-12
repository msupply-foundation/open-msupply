import { formatFileSize, t } from '@/intl';
import type { FileRejection } from '@/ui/elements/inputs/uploadFiles';

/*
 * What this vertical accepts when a user attaches a file — to an asset on the
 * Documents tab, or to a status entry as its evidence. One place, because the
 * rules ARE one: rules.md § documents binds a status entry's files to the same
 * accepted types and the same caps as the record's own.
 */

// PDF/DOC/DOCX/DOCM/XLS/XLSX/XLSM/CSV/TXT/ODT/ODS/JPEG/PNG/WEBP — the shared
// client-side accept list (the server stores any type). Lists both extensions
// and MIME types because a file passes on either: a photo.jfif reported as
// image/jpeg, or a CSV a platform reports with an Excel type, still gets
// through. The MIME types are the current app's DOCUMENT_ACCEPT plus the four
// Office ones it lacks (.doc, .docm, .xls, .xlsm).
export const ACCEPT = [
  '.pdf',
  '.doc',
  '.docx',
  '.docm',
  '.xls',
  '.xlsx',
  '.xlsm',
  '.csv',
  '.txt',
  '.odt',
  '.ods',
  '.jpeg',
  '.jpg',
  '.png',
  '.webp',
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
export const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50MB per file
export const MAX_BATCH_BYTES = 100 * 1024 * 1024; // 100MB per request

/**
 * Per-file rejections as one message: each unacceptable file named with its
 * own reason, because "some of these are wrong" leaves the user guessing which.
 * Acceptable files in the same drop still upload — UploadZone hands those on
 * separately.
 */
export const describeRejections = (rejections: FileRejection<File>[]): string =>
  rejections
    .map(rejection =>
      rejection.reason === 'size'
        ? t('error.file-exceeds-size-limit', {
            filename: rejection.file.name,
            maxSize: formatFileSize(MAX_FILE_BYTES),
          })
        : t('error.file-type-not-supported', {
            filename: rejection.file.name,
          })
    )
    .join('\n');

/** A batch at or over the per-request cap is refused whole, before anything is sent. */
export const batchTooLarge = (files: File[]): boolean =>
  files.reduce((sum, file) => sum + file.size, 0) >= MAX_BATCH_BYTES;
