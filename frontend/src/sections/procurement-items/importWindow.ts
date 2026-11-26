import { createSignal } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { generateUUID } from '@/uuid';
import { untracked, type TrackSave } from '../procurement/frame/saveTracker';
import {
  canAdd,
  fileRows,
  importInput,
  importOutcome,
  itemFinder,
  loadStoreItems,
  readFileTable,
  reviewRows,
  reviewSummary,
  type Added,
  type FileTable,
  type ImportResponse,
  type RefusedRow,
  type ReviewRow,
  type StoreItem,
} from './importItems';
import type { TenderLine } from './itemsList';
import { refusalKey } from './lineWindow';
import {
  ImportTenderLines,
  TenderImportItems,
  type ImportTenderLinesVariables,
} from './tenderItems.generated';

export interface ImportWindowOptions {
  storeId: string;
  tenderId: string;
  /** The tender's lines, for the rows whose item is already on it. */
  lines: () => readonly Pick<TenderLine, 'itemId' | 'lineNumber'>[];
  /**
   * Every item the store can put on a line, or `undefined` on a failure. The
   * store's items over GraphQL by default.
   */
  loadItems?: (storeId: string) => Promise<readonly StoreItem[] | undefined>;
  /**
   * Sends the import; `undefined` when it did not go through. The
   * importTenderLines operation by default.
   */
  send?: (
    storeId: string,
    input: ImportTenderLinesVariables['input']
  ) => Promise<ImportResponse | undefined>;
  /**
   * Counts the import for the tender header's save status; uncounted by
   * default.
   */
  track?: TrackSave;
  /** The lines were added. */
  onImported: (added: Added) => void;
  /** An earlier attempt did add the lines, so the list is re-read. */
  refetch: () => unknown;
  /**
   * The tender left Planning while the window was open, so the page re-reads
   * the tender and shows its status.
   */
  refetchTender: () => unknown;
  /** A new line id; a UUID by default. */
  newId?: () => string;
  /** Reads an uploaded file into a table; the shared reader by default. */
  readTable?: (file: File) => Promise<FileTable | undefined>;
}

/**
 * The server's answer when it didn't take the import as a whole. A final
 * refusal (the tender left Planning, belongs to another store or is gone)
 * answers every retry the same way, so Add stays disabled until a file is
 * read again; after a failure a retry can succeed.
 */
export type WindowRefusal = { message: string; final: boolean };

/** What the review's notice says. */
export type ReviewNotice =
  | { kind: 'blocked' }
  | { kind: 'refused'; message: string; fixFile: boolean }
  | { kind: 'ready' };

const fetchStoreItems = (storeId: string) =>
  loadStoreItems(async (offset, first) => {
    const result = await graphqlFetch(TenderImportItems, {
      storeId,
      page: { offset, first },
    });
    return result.kind === 'success' ? result.data.items : undefined;
  });

const sendImport = async (
  storeId: string,
  input: ImportTenderLinesVariables['input']
): Promise<ImportResponse | undefined> => {
  const result = await graphqlFetch(ImportTenderLines, { storeId, input });
  return result.kind === 'success' ? result.data.importTenderLines : undefined;
};

/**
 * The Import items window's state (spec/procurement/items ui-surface I3).
 * Upload reads the file and checks its rows; Review shows them, and Add sends
 * them all, or Back returns to Upload. A refusal keeps the window on Review
 * with nothing added: a refused row's refusal is shown on that row and a
 * refusal of the whole import in the notice, and Add stays disabled until a
 * file is read again. Only after a failure can Add be tried again. Each row's
 * line id is chosen when the file is read, so a retried Add sends the same
 * ids.
 */
export const createImportWindow = (options: ImportWindowOptions) => {
  const readTable = options.readTable ?? readFileTable;
  const loadItems = options.loadItems ?? fetchStoreItems;
  const send = options.send ?? sendImport;
  const track = options.track ?? untracked;
  const newId = options.newId ?? generateUUID;
  const [step, setStep] = createSignal<'upload' | 'review'>('upload');
  const [fileName, setFileName] = createSignal('');
  const [rows, setRows] = createSignal<ReviewRow[]>([]);
  const [uploadError, setUploadError] = createSignal<string>();
  const [refused, setRefused] = createSignal<RefusedRow>();
  const [windowRefusal, setWindowRefusal] = createSignal<WindowRefusal>();
  const [reading, setReading] = createSignal(false);
  const [busy, setBusy] = createSignal(false);

  // The store's items are read once, on the first file that needs them.
  let storeItems: readonly StoreItem[] | undefined;
  const items = async () => (storeItems ??= await loadItems(options.storeId));

  const unreadable = (name: string) =>
    setUploadError(t('tender.items.import-unreadable', { file: name }));

  const upload = async (file: File) => {
    if (reading()) return;
    setUploadError(undefined);
    setReading(true);
    try {
      const table = await readTable(file);
      if (!table) return unreadable(file.name);
      const read = fileRows(table);
      if (read === 'noCodeColumn')
        return setUploadError(
          t('tender.items.import-no-code-column', { file: file.name })
        );
      const known = await items();
      if (!known) return setUploadError(t('messages.unknown-error'));
      setRows(
        reviewRows(
          read,
          table.decimalComma,
          itemFinder(known),
          options.lines(),
          newId
        )
      );
      setFileName(file.name);
      setRefused(undefined);
      setWindowRefusal(undefined);
      setStep('review');
    } finally {
      setReading(false);
    }
  };

  const back = () => {
    setStep('upload');
    setRows([]);
    setRefused(undefined);
    setWindowRefusal(undefined);
  };

  const addable = () =>
    step() === 'review' && !windowRefusal()?.final && canAdd(rows(), refused());

  const add = async () => {
    if (busy() || !addable()) return;
    setBusy(true);
    setWindowRefusal(undefined);
    const input = importInput(options.tenderId, fileName(), rows());
    const ids = input.lines.map(line => line.id);
    const response = await track(
      send(options.storeId, input),
      sent => importOutcome(sent, ids).kind === 'added'
    );
    setBusy(false);
    const outcome = importOutcome(response, ids);
    switch (outcome.kind) {
      case 'added':
        options.onImported(outcome);
        return;
      case 'rejected':
        setRefused(outcome.refused);
        if (outcome.refused.error.__typename === 'RecordAlreadyExist')
          void options.refetch();
        return;
      case 'refused':
        setWindowRefusal({ message: t(outcome.key), final: true });
        if (outcome.leftPlanning) void options.refetchTender();
        return;
      case 'failed':
        setWindowRefusal({
          message: t('messages.unknown-error'),
          final: false,
        });
    }
  };

  /** The server's refusal of a row, when it refused that one. */
  const refusalOf = (row: ReviewRow) => {
    const rejected = refused();
    return rejected && rows()[rejected.index]?.id === row.id
      ? rejected.error
      : undefined;
  };

  /**
   * The review's one notice (ui-surface I3 › Review). Rows that can't be
   * imported come first, since nothing was sent. Then a refusal: of the whole
   * import, or of a row, which the row's Check repeats and a fixed file gets
   * past. Otherwise the rows are ready to add.
   */
  const notice = (): ReviewNotice => {
    if (rows().some(row => row.problems.length > 0)) return { kind: 'blocked' };
    const whole = windowRefusal();
    if (whole)
      return { kind: 'refused', message: whole.message, fixFile: false };
    const rejected = refused();
    if (rejected)
      return {
        kind: 'refused',
        message: t(refusalKey(rejected.error)),
        fixFile: true,
      };
    return { kind: 'ready' };
  };

  return {
    step,
    fileName,
    rows,
    summary: () => reviewSummary(rows()),
    uploadError,
    notice,
    reading,
    busy,
    addable,
    refusalOf,
    unreadable,
    upload,
    back,
    add,
  };
};
