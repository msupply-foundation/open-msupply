import { createSignal } from 'solid-js';
import { t } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { generateUUID } from '@/uuid';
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
  /** The lines were added. */
  onImported: (added: Added) => void;
  /** An earlier attempt did add the lines, so the list is re-read. */
  refetch: () => unknown;
  /** A new line id; a UUID by default. */
  newId?: () => string;
  /** Reads an uploaded file into a table; the shared reader by default. */
  readTable?: (file: File) => Promise<FileTable | undefined>;
}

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
 * with nothing added: a refused row's refusal is shown on that row, and Add
 * stays disabled until a file is read again. Each row's line id is chosen
 * when the file is read, so a retried Add sends the same ids.
 */
export const createImportWindow = (options: ImportWindowOptions) => {
  const readTable = options.readTable ?? readFileTable;
  const loadItems = options.loadItems ?? fetchStoreItems;
  const send = options.send ?? sendImport;
  const newId = options.newId ?? generateUUID;
  const [step, setStep] = createSignal<'upload' | 'review'>('upload');
  const [fileName, setFileName] = createSignal('');
  const [rows, setRows] = createSignal<ReviewRow[]>([]);
  const [uploadError, setUploadError] = createSignal<string>();
  const [refused, setRefused] = createSignal<RefusedRow>();
  const [windowRefusal, setWindowRefusal] = createSignal<string>();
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

  const addable = () => step() === 'review' && canAdd(rows(), refused());

  const add = async () => {
    if (busy() || !addable()) return;
    setBusy(true);
    setWindowRefusal(undefined);
    const input = importInput(options.tenderId, fileName(), rows());
    const response = await send(options.storeId, input);
    setBusy(false);
    const outcome = importOutcome(
      response,
      input.lines.map(line => line.id)
    );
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
        setWindowRefusal(t(outcome.key));
        return;
      case 'failed':
        setWindowRefusal(t('messages.unknown-error'));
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
   * What the window's notice says once the server refused a row: its refusal,
   * which the row's Check repeats.
   */
  const rowRefusal = () => {
    const rejected = refused();
    return rejected && t(refusalKey(rejected.error));
  };

  return {
    step,
    fileName,
    rows,
    summary: () => reviewSummary(rows()),
    uploadError,
    windowRefusal,
    reading,
    busy,
    addable,
    refusalOf,
    rowRefusal,
    unreadable,
    upload,
    back,
    add,
  };
};
