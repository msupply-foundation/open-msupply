import { localisedDateTime, t, tPlural, type LocaleKey } from '@/intl';
import { formatFileSize } from '@/intl/formatFileSize';
import type { FileRejection } from '@/ui/elements/inputs/uploadFiles';
import type { InvitedSupplier, TenderStatus } from './invitedSuppliers';

// Loading a supplier's quotes from the quote template they returned
// (spec/procurement/sourcing ui-surface SR3 › Quotes, rules § loading quotes,
// § changing a supplier's quotes, § editing by status): when loading is open,
// the request to the `/tender_returned_quote_template` route, and what the
// check and the load answer mean on screen.

// ── When loading is open ────────────────────────────────────────────────────

/**
 * Before the tender is marked as sent (Planning and Confirmed) quotes can't be
 * loaded, and the Quotes tab says what unlocks loading in place of the upload
 * area.
 */
export const quotesLocked = (status: TenderStatus): boolean =>
  status === 'PLANNING' || status === 'CONFIRMED';

/**
 * While the tender is Advertised, a supplier's quotes are uploaded only once
 * the response deadline has passed, so no supplier's quotes are seen before
 * the others are in (rules § loading quotes). Undefined when they can be
 * uploaded; otherwise the deadline, for the line that says when.
 */
export const quotesWaitForDeadline = (
  status: TenderStatus,
  deadline: string | null | undefined,
  now: Date
): string | undefined =>
  status === 'ADVERTISED' &&
  !!deadline &&
  new Date(deadline).getTime() > now.getTime()
    ? deadline
    : undefined;

/**
 * Whether the Quotes tab shows the upload area: from Advertised to
 * Negotiation & Award, with the "create and edit tenders" ability. Once the
 * supplier has quotes, loading replaces them, so it also needs "change
 * suppliers' quotes". The tab itself is shown only with "view suppliers'
 * quotes".
 */
export const canLoadQuotes = (
  status: TenderStatus,
  quoteCount: number,
  abilities: { mutate: boolean; changeQuotes: boolean },
  fromHsh = false
): boolean =>
  // A tender on Health Supply Hub gets its quotes from HSH, and quotes
  // downloaded from it are never replaced by a template (hsh rules § what
  // HSH locks): `fromHsh` is either
  !fromHsh &&
  !quotesLocked(status) &&
  status !== 'FINALISED' &&
  abilities.mutate &&
  (quoteCount === 0 || abilities.changeQuotes);

/** Whether any of the supplier's quotes came from Health Supply Hub. */
export const quotesFromHsh = (
  quotes: readonly { isFromHsh: boolean }[] | undefined
): boolean => !!quotes?.some(quote => quote.isFromHsh);

/** What the upload area takes: the Excel template, or a CSV saved from it. */
export const QUOTE_FILE_ACCEPT = '.xlsx,.csv';

/** The largest file the route takes (`MAX_SYNC_FILE_SIZE_BYTES`). */
export const QUOTE_FILE_MAX_BYTES = 50 * 1024 * 1024;

// ── The route ───────────────────────────────────────────────────────────────

/** `POST /tender_returned_quote_template/{store}/{tender supplier}`. */
export const loadQuotesUrl = (
  storeId: string,
  tenderSupplierId: string,
  options: { dryRun: boolean; timezoneOffset: number }
): string => {
  const query = new URLSearchParams({
    timezoneOffset: String(options.timezoneOffset),
  });
  if (options.dryRun) query.set('dryRun', 'true');
  return `/tender_returned_quote_template/${encodeURIComponent(
    storeId
  )}/${encodeURIComponent(tenderSupplierId)}?${query.toString()}`;
};

/**
 * The request's body: the file, the reason when the load replaces the
 * supplier's quotes, and the check's `quotesLoadedDatetime` when the check
 * found quotes loaded, so the route refuses the load if quotes were loaded
 * since. Nothing else is sent: the date responded, the file's name and time and
 * the log entry are the server's.
 */
export const loadQuotesBody = (
  file: File,
  reason?: string,
  quotesLoadedDatetime?: string | null
): FormData => {
  const body = new FormData();
  body.append('file', file, file.name);
  if (reason?.trim()) body.append('reason', reason.trim());
  if (quotesLoadedDatetime)
    body.append('quotesLoadedDatetime', quotesLoadedDatetime);
  return body;
};

// What the route answers, as it serialises it (server/service/src/tender_quote/
// load). These are REST shapes, not GraphQL ones, so they are declared here.

/** A row that loads as a quote. */
export type QuoteFromFile = {
  /** The row's number in the file, from 1. */
  rowNumber: number;
  tenderLineId: string;
  lineNumber: number;
  itemCode: string;
  itemName: string;
  supplierReference: string | null;
  offeredNumberOfPacks: number;
  offeredPackSize: number;
  pricePerPack: number;
  currencyId: string;
  currencyCode: string;
  shelfLife: string;
  deliveryTime: string;
  /** As the supplier wrote it. */
  manufacturer: string;
  /** The manufacturer of that name in open mSupply, when there is one. */
  manufacturerId: string | null;
  /** SEA, AIR or ROAD, or any other method as the supplier wrote it. */
  deliveryMethod: string;
  supplierComment: string | null;
};

/** Why a row can't be loaded; `column` is the template column's key. */
export type QuoteRowProblem =
  | { kind: 'UNKNOWN_LINE'; value: string | null }
  | { kind: 'LINE_MISMATCH'; lineId: string; lineNumber: string }
  | { kind: 'MISSING'; column: string }
  | { kind: 'NOT_A_NUMBER'; column: string; value: string }
  | { kind: 'NOT_MORE_THAN_ZERO'; column: string }
  | { kind: 'UNKNOWN_CURRENCY'; value: string };

/** A filled-in row that can't be loaded, with each reason. */
export type RefusedQuoteRow = {
  rowNumber: number;
  /** The tender line's number, or the number in the row's Line column. */
  lineNumber: number | null;
  problems: QuoteRowProblem[];
};

/** The check of a file: what will load, what can't, and what it replaces. */
export type QuotesFileCheck = {
  fileName: string;
  quotes: QuoteFromFile[];
  refusedRows: RefusedQuoteRow[];
  /** Each manufacturer the file names that open mSupply doesn't have, in the
   * order the file first gives it. */
  newManufacturers: string[];
  /** Each manufacturer the file names that matches more than one of open
   * mSupply's, in the order the file first gives it. */
  ambiguousManufacturers: string[];
  replacedQuoteCount: number;
  /** When the supplier's quotes were last loaded, as the check found it:
   * null when they never have been. Sent back as it is with the load. */
  quotesLoadedDatetime: string | null;
};

/** Why the route refuses a file or a load. */
export type LoadRefusalCode =
  | 'TENDER_NOT_ADVERTISED'
  | 'RESPONSE_DEADLINE_NOT_PASSED'
  | 'TENDER_IS_FINALISED'
  | 'FILE_UNREADABLE'
  | 'NOT_A_QUOTE_TEMPLATE'
  | 'TEMPLATE_OF_ANOTHER_TENDER'
  | 'TEMPLATE_OF_ANOTHER_SUPPLIER'
  | 'TEMPLATE_LAYOUT_CHANGED'
  | 'NO_LOADABLE_ROWS'
  | 'QUOTES_ALREADY_EVALUATED'
  | 'QUOTES_DOWNLOADED_FROM_HSH'
  | 'TENDER_ADVERTISED_THROUGH_HSH'
  | 'REPLACE_REASON_REQUIRED'
  | 'QUOTES_CHANGED_SINCE_CHECK'
  | 'FILE_TOO_LARGE'
  | 'FORBIDDEN'
  | 'TENDER_SUPPLIER_NOT_FOUND';

const REFUSAL_CODES: readonly string[] = [
  'TENDER_NOT_ADVERTISED',
  'RESPONSE_DEADLINE_NOT_PASSED',
  'TENDER_IS_FINALISED',
  'FILE_UNREADABLE',
  'NOT_A_QUOTE_TEMPLATE',
  'TEMPLATE_OF_ANOTHER_TENDER',
  'TEMPLATE_OF_ANOTHER_SUPPLIER',
  'TEMPLATE_LAYOUT_CHANGED',
  'NO_LOADABLE_ROWS',
  'QUOTES_ALREADY_EVALUATED',
  'QUOTES_DOWNLOADED_FROM_HSH',
  'TENDER_ADVERTISED_THROUGH_HSH',
  'REPLACE_REASON_REQUIRED',
  'QUOTES_CHANGED_SINCE_CHECK',
  'FILE_TOO_LARGE',
  'FORBIDDEN',
  'TENDER_SUPPLIER_NOT_FOUND',
];

export type LoadAnswer =
  /** The dry run's check: nothing is kept yet. */
  | { kind: 'checked'; check: QuotesFileCheck }
  /** The quotes are kept. The window re-reads the supplier and the tender,
   * whose status the server moves on the first load. */
  | { kind: 'loaded'; check: QuotesFileCheck }
  | { kind: 'refused'; code: LoadRefusalCode; refusedRows: RefusedQuoteRow[] }
  /** The session has ended: the user signs in again and retries. */
  | { kind: 'signedOut' }
  /** Anything else: an unexpected answer, or the server unreachable. */
  | { kind: 'failed'; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isCheck = (value: Record<string, unknown>): boolean =>
  typeof value.fileName === 'string' &&
  Array.isArray(value.quotes) &&
  Array.isArray(value.refusedRows) &&
  Array.isArray(value.newManufacturers) &&
  Array.isArray(value.ambiguousManufacturers) &&
  typeof value.replacedQuoteCount === 'number' &&
  (value.quotesLoadedDatetime === null ||
    typeof value.quotesLoadedDatetime === 'string');

/**
 * What the route's answer means. A refusal is `{ error: CODE }`, with the
 * refused rows when no row can be loaded; a check or a load is the check,
 * which a load extends with the ids of the quotes it kept.
 */
export const loadAnswer = (
  ok: boolean,
  httpStatus: number,
  json: unknown
): LoadAnswer => {
  if (httpStatus === 401) return { kind: 'signedOut' };
  if (!isRecord(json)) return { kind: 'failed', message: `HTTP ${httpStatus}` };
  if (!ok) {
    const code = typeof json.error === 'string' ? json.error : '';
    if (!REFUSAL_CODES.includes(code))
      return { kind: 'failed', message: code || `HTTP ${httpStatus}` };
    return {
      kind: 'refused',
      // Trusted: the code is one of the route's, checked just above.
      code: code as LoadRefusalCode,
      refusedRows: Array.isArray(json.refusedRows)
        ? (json.refusedRows as RefusedQuoteRow[])
        : [],
    };
  }
  if (!isCheck(json)) return { kind: 'failed', message: `HTTP ${httpStatus}` };
  // Trusted: the route's own JSON, its shape checked above.
  const check = json as unknown as QuotesFileCheck;
  return Array.isArray(json.quoteIds)
    ? { kind: 'loaded', check }
    : { kind: 'checked', check };
};

/**
 * Sends the file to the route, to check it (`dryRun`) or to load it. Never
 * throws: an unreachable server comes back as `failed`.
 */
export const sendQuotesFile = async (
  url: string,
  body: FormData,
  fetcher: typeof fetch = fetch
): Promise<LoadAnswer> => {
  try {
    const response = await fetcher(url, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      body,
    });
    const json: unknown = await response.json().catch(() => undefined);
    return loadAnswer(response.ok, response.status, json);
  } catch (error) {
    return {
      kind: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

// ── The check, before anything is kept ──────────────────────────────────────

/** The "no …" reason for each required detail left blank. */
const MISSING: Record<string, LocaleKey> = {
  OFFERED_NUMBER_OF_PACKS: 'tender.sourcing.row-reason-no-packs',
  OFFERED_PACK_SIZE: 'tender.sourcing.row-reason-no-pack-size',
  PRICE_PER_PACK: 'tender.sourcing.row-reason-no-price',
  CURRENCY: 'tender.sourcing.row-reason-no-currency',
  SHELF_LIFE: 'tender.sourcing.row-reason-no-shelf-life',
  DELIVERY_TIME: 'tender.sourcing.row-reason-no-delivery-time',
  MANUFACTURER: 'tender.sourcing.row-reason-no-manufacturer',
  DELIVERY_METHOD: 'tender.sourcing.row-reason-no-delivery-method',
};

/** The name of each detail a number is read from, as the quote shows it. */
const DETAIL: Record<string, LocaleKey> = {
  LINE_NUMBER: 'label.line-number',
  OFFERED_NUMBER_OF_PACKS: 'label.number-of-packs',
  OFFERED_PACK_SIZE: 'label.pack-size',
  PRICE_PER_PACK: 'label.price-per-pack',
};

const detail = (column: string): string => {
  const key = DETAIL[column];
  return key ? t(key) : column;
};

/** One reason a row can't be loaded, such as "no price per pack". */
export const problemText = (problem: QuoteRowProblem): string => {
  switch (problem.kind) {
    case 'UNKNOWN_LINE':
      return t('tender.sourcing.row-reason-unknown-line');
    case 'LINE_MISMATCH':
      return t('tender.sourcing.row-reason-line-mismatch');
    case 'MISSING': {
      // Every required column has its reason; an unknown one is named as is.
      const key = MISSING[problem.column];
      return key ? t(key) : problem.column;
    }
    case 'NOT_A_NUMBER':
      return t('tender.sourcing.row-reason-not-a-number', {
        detail: detail(problem.column),
        value: problem.value,
      });
    case 'NOT_MORE_THAN_ZERO':
      return t('tender.sourcing.row-reason-not-more-than-zero', {
        detail: detail(problem.column),
      });
    case 'UNKNOWN_CURRENCY':
      return t('tender.sourcing.row-reason-unknown-currency', {
        value: problem.value,
      });
  }
};

/**
 * A refused row as the check lists it: its line number and every reason,
 * such as "Line 4: no price per pack". A row with no line number (its Line
 * column blank or not a number) is named by its row in the file.
 */
export const refusedRowText = (row: RefusedQuoteRow): string => {
  const reason = row.problems.map(problemText).join('; ');
  return row.lineNumber === null
    ? t('tender.sourcing.row-reason-file-row', { row: row.rowNumber, reason })
    : t('tender.sourcing.row-reason', { line: row.lineNumber, reason });
};

/** The quotes in line-number order, rows of one line in the file's order. */
export const inLineOrder = <
  T extends { lineNumber: number; rowNumber: number },
>(
  quotes: readonly T[]
): T[] =>
  [...quotes].sort(
    (a, b) => a.lineNumber - b.lineNumber || a.rowNumber - b.rowNumber
  );

/** What the check shows before anything is kept. */
/** A note with the names it lists, each shown on its own: a name may hold a
 * comma, so joined names wouldn't read apart. */
export type NamesNote = { heading: string; names: string[] };

const namesNote = (heading: string, names: string[]): NamesNote | undefined =>
  names.length > 0 ? { heading, names } : undefined;

export type LoadReview = {
  /** "_file_: _n_ quotes, matched to this tender and to _supplier_." */
  matched: string;
  /** "_m_ rows cannot be loaded and are left out.", when some can't. */
  leftOut?: string;
  /** "New manufacturers, loaded as written:" and the names, when the file
   * names any open mSupply doesn't have. */
  newManufacturers?: NamesNote;
  /** "Manufacturers that match more than one in open mSupply, loaded with no
   * link:" and the names, when the file names any. */
  ambiguousManufacturers?: NamesNote;
  /** Each row that can't be loaded, with its line number and reason. */
  refusedRows: string[];
  /** "Loading replaces the _k_ quotes already here.", when it replaces. */
  replaces?: string;
  /** The quotes to be loaded, in line-number order. */
  quotes: QuoteFromFile[];
  /** "Load _n_ quotes". */
  loadLabel: string;
};

export const loadReview = (
  check: QuotesFileCheck,
  supplierName: string
): LoadReview => {
  const count = check.quotes.length;
  const left = check.refusedRows.length;
  return {
    matched: tPlural('tender.sourcing.check-matched', count, {
      file: check.fileName,
      supplier: supplierName,
    }),
    leftOut:
      left > 0 ? tPlural('tender.sourcing.rows-left-out', left) : undefined,
    refusedRows: check.refusedRows.map(refusedRowText),
    newManufacturers: namesNote(
      t('tender.sourcing.new-manufacturers'),
      check.newManufacturers
    ),
    ambiguousManufacturers: namesNote(
      t('tender.sourcing.ambiguous-manufacturers'),
      check.ambiguousManufacturers
    ),
    replaces:
      check.replacedQuoteCount > 0
        ? tPlural('tender.sourcing.replaces', check.replacedQuoteCount)
        : undefined,
    quotes: inLineOrder(check.quotes),
    loadLabel: tPlural('tender.sourcing.load-n-quotes', count),
  };
};

/**
 * Whether a load's answer leaves the check standing, with the reason typed:
 * a load that never reached the route, failed in it or found the session
 * ended can be tried again as it is. A refusal means the file or the
 * supplier's quotes are no longer what was checked, so the check is dropped.
 */
export const keepsCheck = (answer: LoadAnswer): boolean =>
  answer.kind === 'failed' || answer.kind === 'signedOut';

/**
 * Whether a load's answer means the supplier's quotes changed while the file
 * was being checked (quotes loaded from another window), so the window reads
 * them, and the tender, again: the user then sees what choosing the file
 * again will replace.
 */
export const rereadsQuotes = (answer: LoadAnswer): boolean =>
  answer.kind === 'refused' && answer.code === 'QUOTES_CHANGED_SINCE_CHECK';

/** What the quotes window does after a load's answer. */
export type LoadSettlement = {
  /** Drop the check, the refusal and the reason typed. */
  reset: () => void;
  /** Show a refused or failed answer (or ask the user to sign in again). */
  refuse: (answer: LoadAnswer, fileName: string) => void;
  /** Read the supplier's quotes, and the tender, again. */
  reread: () => void;
};

/**
 * Settles a load: kept quotes clear the window and are read again; any other
 * answer is shown, keeping the check only when the load can be tried again,
 * and the loaded-since-check refusal reads the quotes again too, so the window
 * stops showing the quotes as they were before another window loaded them.
 */
export const settleLoad = (
  answer: LoadAnswer,
  fileName: string,
  settle: LoadSettlement
): void => {
  if (answer.kind === 'loaded' || answer.kind === 'checked') {
    settle.reset();
    settle.reread();
    return;
  }
  if (!keepsCheck(answer)) settle.reset();
  settle.refuse(answer, fileName);
  if (rereadsQuotes(answer)) settle.reread();
};

/**
 * Load _n_ quotes is enabled once there is a quote to load, and, when the
 * load replaces the supplier's quotes, a reason; never while loading.
 */
export const canConfirmLoad = (
  check: QuotesFileCheck,
  reason: string,
  loading: boolean
): boolean =>
  !loading &&
  check.quotes.length > 0 &&
  (check.replacedQuoteCount === 0 || reason.trim() !== '');

/**
 * A file or load the route refuses, as the Quotes tab says it in place of the
 * check. Quotes already evaluated can't be replaced: that is a warning, and
 * the check then offers only Cancel.
 */
export type LoadRefusal = {
  severity: 'error' | 'warning';
  message: string;
  /** The rows of a file none of whose rows can be loaded. */
  refusedRows: string[];
};

export const loadRefusal = (
  answer: Extract<LoadAnswer, { kind: 'refused' | 'failed' }>,
  fileName: string,
  supplierName: string
): LoadRefusal => {
  const error = (message: string, refusedRows: string[] = []) => ({
    severity: 'error' as const,
    message,
    refusedRows,
  });
  if (answer.kind === 'failed')
    return error(t('error.an-error-occurred', { message: answer.message }));
  const file = { file: fileName, supplier: supplierName };
  switch (answer.code) {
    case 'TEMPLATE_OF_ANOTHER_SUPPLIER':
      return error(t('tender.sourcing.file-other-supplier', file));
    case 'TEMPLATE_OF_ANOTHER_TENDER':
    case 'NOT_A_QUOTE_TEMPLATE':
      return error(t('tender.sourcing.file-not-template', file));
    case 'TEMPLATE_LAYOUT_CHANGED':
      return error(t('tender.sourcing.file-layout-changed', file));
    case 'NO_LOADABLE_ROWS':
      return error(
        t('tender.sourcing.file-no-rows', file),
        answer.refusedRows.map(refusedRowText)
      );
    case 'FILE_UNREADABLE':
      return error(t('tender.sourcing.file-unreadable', file));
    case 'QUOTES_ALREADY_EVALUATED':
      return {
        severity: 'warning',
        message: t('tender.sourcing.cannot-replace-evaluated'),
        refusedRows: [],
      };
    case 'QUOTES_DOWNLOADED_FROM_HSH':
      return error(t('tender.sourcing.cannot-replace-hsh'));
    case 'TENDER_ADVERTISED_THROUGH_HSH':
      return error(t('tender.sourcing.load-refused-hsh'));
    case 'TENDER_NOT_ADVERTISED':
      return error(t('tender.sourcing.quotes-before-sent'));
    case 'RESPONSE_DEADLINE_NOT_PASSED':
      return error(t('tender.sourcing.quotes-before-deadline-refused'));
    case 'TENDER_IS_FINALISED':
      return error(t('tender.sourcing.load-refused-finalised'));
    // The server refuses a load whose check is out of date with
    // QUOTES_CHANGED_SINCE_CHECK before it looks at the reason, so
    // REPLACE_REASON_REQUIRED only comes back for a load sent without the
    // reason its check asked for, which the Load button doesn't allow. It
    // shares the out-of-date message as a fallback.
    case 'QUOTES_CHANGED_SINCE_CHECK':
    case 'REPLACE_REASON_REQUIRED':
      return error(t('tender.sourcing.load-refused-quotes-changed', file));
    case 'TENDER_SUPPLIER_NOT_FOUND':
      return error(t('tender.sourcing.load-refused-supplier-removed', file));
    case 'FILE_TOO_LARGE':
      return error(tooLarge(fileName));
    case 'FORBIDDEN':
      return error(t('error.permission-denied.generic'));
  }
};

const tooLarge = (fileName: string): string =>
  t('error.file-exceeds-size-limit', {
    filename: fileName,
    maxSize: formatFileSize(QUOTE_FILE_MAX_BYTES),
  });

/**
 * A file the upload area turns away before sending it: too large for the
 * route, or not the template or a CSV.
 */
export const pickRefusal = (rejection: FileRejection<File>): LoadRefusal => ({
  severity: 'error',
  message:
    rejection.reason === 'size'
      ? tooLarge(rejection.file.name)
      : t('tender.sourcing.file-unreadable', { file: rejection.file.name }),
  refusedRows: [],
});

// ── Keyboard focus ──────────────────────────────────────────────────────────

/**
 * Where keyboard focus goes once a step of loading has changed the tab, so
 * it never falls back to the window (spec/ui-standards accessibility): into
 * the check (its reason while one is still needed, otherwise Load); to the
 * only button a warning offers; otherwise back to Browse files, or to the tab
 * itself when there is no upload area.
 */
export type QuotesTabFocus =
  'reason' | 'confirm' | 'dismiss' | 'upload' | 'tab';

export const quotesTabFocus = (state: {
  check?: QuotesFileCheck;
  reason: string;
  refusal?: LoadRefusal;
  uploadShown: boolean;
}): QuotesTabFocus => {
  if (state.check)
    return state.check.replacedQuoteCount > 0 && state.reason.trim() === ''
      ? 'reason'
      : 'confirm';
  if (state.refusal?.severity === 'warning') return 'dismiss';
  return state.uploadShown ? 'upload' : 'tab';
};

// ── After loading ───────────────────────────────────────────────────────────

/**
 * "From _file_, loaded _date and time_.", once the supplier's quotes have been
 * loaded from a file.
 */
export const loadedFromLine = (
  supplier: Pick<InvitedSupplier, 'quotesFileName' | 'quotesLoadedDatetime'>
): string | undefined =>
  supplier.quotesFileName && supplier.quotesLoadedDatetime
    ? t('tender.sourcing.loaded-from', {
        file: supplier.quotesFileName,
        datetime: localisedDateTime(supplier.quotesLoadedDatetime),
      })
    : undefined;
