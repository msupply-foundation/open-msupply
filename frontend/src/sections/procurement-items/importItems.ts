import { t, tPlural, type LocaleKey } from '@/intl';
import {
  parseCsv,
  readCsvFile,
  sniffSeparator,
  toCsv,
} from '@/domain/reportFiles';
import {
  CSV_ACCEPT,
  findHeaderRow,
  isCsvFileName,
  parseImportNumber,
} from '@/domain/csvImport';
import type { TenderLine } from './itemsList';
import { TEMPLATE_HEADINGS } from './itemsToCsv';
import { packsTotal, wholePacks } from './lineQuantity';
import { refusalKey } from './lineWindow';
import type {
  ImportTenderLinesResult,
  ImportTenderLinesVariables,
  TenderImportItemsResult,
} from './tenderItems.generated';

// Importing items from a file (spec/procurement/items rules § adding items ›
// from a file, ui-surface I3): the file is read into rows by its column
// headings, each row is checked against the store's items and the tender's
// lines, and the rows that pass become one all-or-nothing import. Pure apart
// from reading the uploaded file, so node vitest covers it directly.

// ── The file ───────────────────────────────────────────────────────────────

/** The values a row of the file can carry, one per template column. */
export type ImportField =
  | 'itemCode'
  | 'itemName'
  | 'productSpecifications'
  | 'unit'
  | 'packSize'
  | 'totalQuantity'
  | 'conditions'
  | 'comments';

const IMPORT_FIELDS: readonly ImportField[] = [
  'itemCode',
  'itemName',
  'productSpecifications',
  'unit',
  'packSize',
  'totalQuantity',
  'conditions',
  'comments',
];

/**
 * The headings each value is found under, the template's first. The others
 * are the headings of legacy mSupply's (4D) template and the words a team
 * commonly heads the same column with. A column under any other heading, such
 * as the export's line number, is ignored.
 */
export const FIELD_HEADINGS: Record<ImportField, readonly string[]> = {
  itemCode: [TEMPLATE_HEADINGS[0], 'Code', 'Item_code'],
  itemName: [TEMPLATE_HEADINGS[1], 'Name', 'Item_name'],
  productSpecifications: [
    TEMPLATE_HEADINGS[2],
    'Product specification',
    'Specifications',
  ],
  unit: [TEMPLATE_HEADINGS[3]],
  packSize: [TEMPLATE_HEADINGS[4], 'Pack size', 'Pack_size', 'Pack'],
  totalQuantity: [
    TEMPLATE_HEADINGS[5],
    'Total quantity (units)',
    'Total units',
    'Quantity',
  ],
  conditions: [TEMPLATE_HEADINGS[6], 'Condition', 'Supply conditions'],
  comments: [TEMPLATE_HEADINGS[7], 'Comment', 'Internal comment'],
};

/** A heading as it is matched: any case, any spacing, `_` read as a space. */
const headingKey = (heading: string): string =>
  heading.replace(/_/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();

/** The blank template (OMS-REG-PRCM-ITM-07.1): the headings and no rows. */
export const templateCsv = (): string => toCsv([...TEMPLATE_HEADINGS], []);

/** What the upload zone takes: a CSV, or an Excel workbook it can refuse. */
export const IMPORT_ACCEPT = `${CSV_ACCEPT},.xlsx`;

/** A file read as a table of cells. */
export type FileTable = {
  cells: string[][];
  /** The file separates its fields with `;`, so a comma is a decimal mark. */
  decimalComma: boolean;
};

/** A CSV file's text as a table, with its separator sniffed. */
export const tableFromCsv = (text: string): FileTable => {
  const separator = sniffSeparator(text);
  return { cells: parseCsv(text, separator), decimalComma: separator === ';' };
};

/**
 * The one place an uploaded file becomes a table, or `undefined` when it
 * can't be read. TO-DO: read an Excel workbook (.xlsx) here
 * (OMS-REG-PRCM-ITM-07.2); the front end has no spreadsheet reader yet, so a
 * workbook is refused as unreadable.
 */
export const readFileTable = async (
  file: Blob & { name: string }
): Promise<FileTable | undefined> => {
  if (!isCsvFileName(file.name)) return undefined;
  try {
    return tableFromCsv(await readCsvFile(file));
  } catch {
    return undefined;
  }
};

/** How many rows at the top of a file are searched for its headings. */
const HEADER_SCAN_ROWS = 5;

/** One row of the file, by the value each of its columns carries. */
export type FileRow = {
  /** Its row in the file, counting the heading row and any above it. */
  row: number;
  values: Record<ImportField, string>;
};

/**
 * The file's rows under its headings, or `noCodeColumn` when no heading in
 * its first rows names the item code, or nothing is under it
 * (OMS-REG-PRCM-ITM-07.3). Blank rows are skipped.
 */
export const fileRows = (table: FileTable): FileRow[] | 'noCodeColumn' => {
  // The heading row is found with the same matching its columns are read by.
  const headerIndex = findHeaderRow(
    table.cells.slice(0, HEADER_SCAN_ROWS).map(cells => cells.map(headingKey)),
    FIELD_HEADINGS.itemCode.map(headingKey),
    HEADER_SCAN_ROWS
  );
  if (headerIndex === -1) return 'noCodeColumn';
  const header = (table.cells[headerIndex] ?? []).map(headingKey);
  const columnOf = (field: ImportField): number => {
    for (const heading of FIELD_HEADINGS[field]) {
      const index = header.indexOf(headingKey(heading));
      if (index !== -1) return index;
    }
    return -1;
  };
  const columns = IMPORT_FIELDS.map(field => [field, columnOf(field)] as const);

  const rows: FileRow[] = [];
  table.cells.slice(headerIndex + 1).forEach((cells, index) => {
    if (cells.every(cell => cell.trim() === '')) return;
    const values = {} as Record<ImportField, string>;
    for (const [field, column] of columns)
      values[field] = column === -1 ? '' : (cells[column] ?? '').trim();
    rows.push({ row: headerIndex + index + 2, values });
  });
  return rows.length === 0 ? 'noCodeColumn' : rows;
};

// ── The store's items ──────────────────────────────────────────────────────

export type StoreItem = TenderImportItemsResult['items']['nodes'][number];

type ItemsPage = TenderImportItemsResult['items'];

/** The store's items are read in pages of the item query's largest size. */
export const ITEMS_PAGE_SIZE = 5000;

/**
 * Every item the store can put on a line, a page at a time, or `undefined`
 * when a page didn't come back.
 */
export const loadStoreItems = async (
  fetchPage: (offset: number, first: number) => Promise<ItemsPage | undefined>
): Promise<StoreItem[] | undefined> => {
  const items: StoreItem[] = [];
  for (;;) {
    const page = await fetchPage(items.length, ITEMS_PAGE_SIZE);
    if (!page) return undefined;
    items.push(...page.nodes);
    if (page.nodes.length === 0 || items.length >= page.totalCount)
      return items;
  }
};

/**
 * Finds an item by its code: the code exactly as written, or failing that in
 * any case, when only one item has it in that case.
 */
export const itemFinder = (
  items: readonly StoreItem[]
): ((code: string) => StoreItem | undefined) => {
  const exact = new Map<string, StoreItem>();
  const anyCase = new Map<string, StoreItem | null>();
  for (const item of items) {
    if (!exact.has(item.code)) exact.set(item.code, item);
    const key = item.code.toLowerCase();
    anyCase.set(key, anyCase.has(key) ? null : item);
  }
  return code =>
    exact.get(code) ?? anyCase.get(code.toLowerCase()) ?? undefined;
};

// ── Checking the rows ──────────────────────────────────────────────────────

/**
 * Why a row can't be imported (OMS-REG-PRCM-ITM-08.1, .2, .4, .5). A pack size
 * is optional, so `invalidPackSize` is a pack size given that isn't a number
 * greater than zero; a row with none is a total-quantity-only line.
 */
export type Problem =
  'noItemCode' | 'noItemFound' | 'invalidPackSize' | 'noTotalUnits';

/** The order problems are listed and counted in. */
export const PROBLEMS: readonly Problem[] = [
  'noItemCode',
  'noItemFound',
  'invalidPackSize',
  'noTotalUnits',
];

/** Something about a row that is worth a look but doesn't stop it. */
export type Flag =
  | { kind: 'nameDiffers'; file: string; item: string }
  | { kind: 'unitDiffers'; file: string; item: string }
  | { kind: 'alreadyOnTender'; lineNumbers: number[] }
  /** The lines the other rows with its item will be added as. */
  | { kind: 'repeatedInFile'; lineNumbers: number[] };

/** A row of the review. */
export type ReviewRow = {
  /** The id the row's line is added under, kept for every retry. */
  id: string;
  row: number;
  itemCode: string;
  /** The file's item name, shown dimmed where no item matches. */
  fileName: string;
  item: StoreItem | undefined;
  /** The file's pack size and total as written, for the issues file. */
  filePackSize: string;
  fileTotal: string;
  packSize: number | undefined;
  /** The file gives no pack size: a total-quantity-only line, which
   *  suppliers may quote in any pack (OMS-REG-PRCM-ITM-07.13). */
  totalOnly: boolean;
  numberOfPacks: number | undefined;
  totalQuantity: number | undefined;
  supplyConditions: string;
  internalComment: string;
  problems: Problem[];
  flags: Flag[];
};

/** A pack size or total: a number greater than zero, or nothing. */
const positive = (raw: string, decimalComma: boolean): number | undefined => {
  const value = parseImportNumber(raw, decimalComma);
  return value !== undefined && value > 0 ? value : undefined;
};

/**
 * A value the file gives that differs from the item's. A blank cell gives no
 * value, and a value mSupply doesn't hold has nothing to differ from.
 */
const differs = (file: string, item: string | null | undefined): boolean =>
  file !== '' && !!item && file !== item.trim();

/**
 * Checks each of the file's rows (rules § adding items › from a file). A row
 * can't be imported without an item code, an item visible in the store and a
 * total, nor with a pack size or total that isn't a number greater than zero.
 * The pack size is optional: a row with none is a total-quantity-only line.
 * Its packs are the total ÷ the pack size rounded up, and its total the pack
 * size × the packs.
 * The item name and unit are checked against the item's. The product
 * specifications aren't: the item record holds none yet (spec/procurement
 * data.md `item`, ⚠️ VERIFY), so a file's specifications have nothing to
 * differ from. An item already on the tender, or on another row, is flagged.
 */
export const reviewRows = (
  rows: readonly FileRow[],
  decimalComma: boolean,
  findItem: (code: string) => StoreItem | undefined,
  lines: readonly Pick<TenderLine, 'itemId' | 'lineNumber'>[],
  newId: () => string
): ReviewRow[] => {
  const reviewed = rows.map((fileRow): ReviewRow => {
    const { values } = fileRow;
    const problems: Problem[] = [];
    const flags: Flag[] = [];
    const item = values.itemCode ? findItem(values.itemCode) : undefined;
    if (!values.itemCode) problems.push('noItemCode');
    else if (!item) problems.push('noItemFound');

    const totalOnly = values.packSize === '';
    const packSize = positive(values.packSize, decimalComma);
    const total = positive(values.totalQuantity, decimalComma);
    if (!totalOnly && packSize === undefined) problems.push('invalidPackSize');
    if (total === undefined) problems.push('noTotalUnits');
    const numberOfPacks =
      packSize !== undefined && total !== undefined
        ? wholePacks(total, packSize)
        : undefined;

    if (item) {
      if (differs(values.itemName, item.name))
        flags.push({
          kind: 'nameDiffers',
          file: values.itemName,
          item: item.name,
        });
      if (differs(values.unit, item.unitName))
        flags.push({
          kind: 'unitDiffers',
          file: values.unit,
          item: item.unitName ?? '',
        });
      const onLines = lines
        .filter(line => line.itemId === item.id)
        .map(line => line.lineNumber)
        .sort((a, b) => a - b);
      if (onLines.length > 0)
        flags.push({ kind: 'alreadyOnTender', lineNumbers: onLines });
    }

    return {
      id: newId(),
      row: fileRow.row,
      itemCode: values.itemCode,
      fileName: values.itemName,
      item,
      filePackSize: values.packSize,
      fileTotal: values.totalQuantity,
      packSize,
      totalOnly,
      numberOfPacks,
      totalQuantity:
        packSize !== undefined && numberOfPacks !== undefined
          ? packsTotal(packSize, numberOfPacks)
          : total,
      supplyConditions: values.conditions,
      internalComment: values.comments,
      problems,
      flags,
    };
  });

  // Rows are added after the existing lines in the file's order, so a row's
  // place in the file is the line it becomes.
  const firstLine = lines.length + 1;
  reviewed.forEach((row, index) => {
    if (!row.item) return;
    const others = reviewed.flatMap((other, otherIndex) =>
      otherIndex !== index && other.item?.id === row.item?.id
        ? [firstLine + otherIndex]
        : []
    );
    if (others.length > 0)
      row.flags.push({ kind: 'repeatedInFile', lineNumbers: others });
  });
  return reviewed;
};

/** Whether a flag is a difference from mSupply's item. */
const isDifference = (flag: Flag): boolean =>
  flag.kind === 'nameDiffers' || flag.kind === 'unitDiffers';

/** What the review's notice counts (OMS-REG-PRCM-ITM-08.7, .9). */
export type ReviewSummary = {
  rows: number;
  /** Rows that can't be imported. */
  blocked: number;
  /** How many rows have each problem, in the order they are listed. */
  problems: Array<{ problem: Problem; count: number }>;
  /** Rows whose name or unit differs from mSupply's. */
  differ: number;
};

export const reviewSummary = (rows: readonly ReviewRow[]): ReviewSummary => ({
  rows: rows.length,
  blocked: rows.filter(row => row.problems.length > 0).length,
  problems: PROBLEMS.map(problem => ({
    problem,
    count: rows.filter(row => row.problems.includes(problem)).length,
  })).filter(entry => entry.count > 0),
  differ: rows.filter(row => row.flags.some(isDifference)).length,
});

/**
 * The notice's tone once every row can be imported (ui-surface I3 › review):
 * a warning while some rows differ from the item list, so they get a look
 * before they are added; a success when every row is clean.
 */
export const readyTone = (
  summary: Pick<ReviewSummary, 'differ'>
): 'warning' | 'success' => (summary.differ > 0 ? 'warning' : 'success');

/**
 * Nothing can be added while any row can't be imported, or the server
 * refused a row (OMS-REG-PRCM-ITM-08.7).
 */
export const canAdd = (
  rows: readonly ReviewRow[],
  refused: RefusedRow | undefined
): boolean =>
  rows.length > 0 && !refused && rows.every(row => row.problems.length === 0);

const PROBLEM_CHECKS: Record<Problem, LocaleKey> = {
  noItemCode: 'tender.items.check-no-item-code',
  noItemFound: 'tender.items.check-no-item-found',
  invalidPackSize: 'tender.items.check-invalid-pack-size',
  noTotalUnits: 'tender.items.no-total-units',
};

const PROBLEM_COUNTS: Record<Problem, LocaleKey> = {
  noItemCode: 'tender.items.import-count-no-item-code',
  noItemFound: 'tender.items.import-count-no-item-found',
  invalidPackSize: 'tender.items.import-count-invalid-pack-size',
  noTotalUnits: 'tender.items.import-count-no-total-units',
};

/**
 * "items.csv has 6 rows. 5 cannot be imported:": the error notice's lead. Two
 * sentences, each plural on its own count, so a language whose verb agrees
 * with the number reads "1 cannot" and "5 cannot" in its own forms.
 */
export const blockedMessage = (
  file: string,
  summary: Pick<ReviewSummary, 'rows' | 'blocked'>
) =>
  `${tPlural('tender.items.import-file-rows', summary.rows, { file })} ${tPlural(
    'tender.items.import-rows-blocked',
    summary.blocked
  )}`;

/** "3 with no item found": one line of the error notice. */
export const problemCount = (entry: { problem: Problem; count: number }) =>
  t(PROBLEM_COUNTS[entry.problem], { count: entry.count });

/** What the Check column says about a flag. */
const flagCheck = (flag: Flag): string => {
  switch (flag.kind) {
    case 'nameDiffers':
      return t('tender.items.check-name-differs', { name: flag.file });
    case 'unitDiffers':
      return t('tender.items.check-unit-differs', { unit: flag.file });
    case 'alreadyOnTender':
      return t('tender.items.check-already-on-tender');
    case 'repeatedInFile':
      return tPlural('tender.items.also-on-lines', flag.lineNumbers.length, {
        lines: flag.lineNumbers.join(', '),
      });
  }
};

/** A row the server refused when adding, by its place in the input. */
export type RefusedRow = { index: number; error: RejectedLineError };

export type ImportResponse = ImportTenderLinesResult['importTenderLines'];
type ImportError = Extract<
  ImportResponse,
  { __typename: 'ImportTenderLinesError' }
>['error'];
export type RejectedLineError = Extract<
  ImportError,
  { __typename: 'ImportTenderLineRejected' }
>['error'];

/**
 * The Check column (ui-surface I3): each problem, each flag, that a row of an
 * item with no pack size may be quoted in any pack, and any refusal from the
 * server, or OK when there is none. The pack note is information only: it
 * neither tints the row nor goes in the issues file. It shows only on a row
 * with no problems, as a row that can't be imported (one with no total, say)
 * would read as fine beside it.
 */
export const checkTexts = (
  row: ReviewRow,
  refusal?: RejectedLineError
): string[] => {
  const texts = [
    ...row.problems.map(problem => t(PROBLEM_CHECKS[problem])),
    ...row.flags.map(flagCheck),
    ...(row.item && row.totalOnly && row.problems.length === 0
      ? [t('tender.items.check-total-only-any-pack')]
      : []),
    ...(refusal ? [t(refusalKey(refusal))] : []),
  ];
  return texts.length > 0 ? texts : [t('button.ok')];
};

/**
 * A row that can't be imported is tinted as an error; one with a flag as a
 * warning.
 */
export const rowTone = (
  row: ReviewRow,
  refused: boolean
): 'error' | 'warning' | undefined =>
  row.problems.length > 0 || refused
    ? 'error'
    : row.flags.length > 0
      ? 'warning'
      : undefined;

// ── The issues file ────────────────────────────────────────────────────────

/**
 * The issues file's headings. Like the template's, they are the file
 * format's, the same in every language.
 */
export const ISSUE_HEADINGS = [
  'Row',
  'Item code',
  'Issue',
  'File value',
  'mSupply value',
] as const;

type IssueRow = [number, string, string, string, string];

/**
 * One row per problem and flag (OMS-REG-PRCM-ITM-08.12), with the file's
 * value beside mSupply's where the issue has them.
 */
export const issueRows = (rows: readonly ReviewRow[]): IssueRow[] =>
  rows.flatMap(row => {
    const issue = (text: string, file: string, msupply: string): IssueRow => [
      row.row,
      row.itemCode,
      text,
      file,
      msupply,
    ];
    return [
      ...row.problems.map(problem => {
        const text = t(PROBLEM_CHECKS[problem]);
        switch (problem) {
          case 'noItemCode':
            return issue(text, '', '');
          case 'noItemFound':
            return issue(text, row.itemCode, '');
          case 'invalidPackSize':
            return issue(text, row.filePackSize, '');
          case 'noTotalUnits':
            return issue(text, row.fileTotal, '');
        }
      }),
      ...row.flags.map(flag => {
        const text = flagCheck(flag);
        switch (flag.kind) {
          case 'nameDiffers':
          case 'unitDiffers':
            return issue(text, flag.file, flag.item);
          case 'alreadyOnTender':
            return issue(text, row.itemCode, flag.lineNumbers.join(', '));
          case 'repeatedInFile':
            return issue(text, row.itemCode, '');
        }
      }),
    ];
  });

/** Whether there is anything to export as issues. */
export const hasIssues = (rows: readonly ReviewRow[]): boolean =>
  rows.some(row => row.problems.length > 0 || row.flags.length > 0);

export const issuesCsv = (rows: readonly ReviewRow[]): string =>
  toCsv([...ISSUE_HEADINGS], issueRows(rows));

// ── Adding ─────────────────────────────────────────────────────────────────

const note = (text: string): string | null => (text === '' ? null : text);

/**
 * The import's input: one line per row in the file's order, each with its
 * pack size, packs, total, conditions and comment, and no estimated price.
 * Only rows that can be imported are sent, which `canAdd` holds to.
 */
export const importInput = (
  tenderId: string,
  fileName: string,
  rows: readonly ReviewRow[]
): ImportTenderLinesVariables['input'] => ({
  tenderId,
  fileName,
  lines: rows.flatMap(row =>
    row.item
      ? [
          {
            id: row.id,
            itemId: row.item.id,
            quantity: {
              packSize: row.packSize ?? null,
              numberOfPacks: row.numberOfPacks ?? null,
              totalQuantity: row.totalQuantity ?? null,
            },
            supplyConditions: note(row.supplyConditions),
            internalComment: note(row.internalComment),
          },
        ]
      : []
  ),
});

/** Where the added lines went: their ids, and the first and last number. */
export type Added = {
  ids: string[];
  first: number;
  last: number;
};

export type ImportOutcome =
  | ({ kind: 'added' } & Added)
  | { kind: 'rejected'; refused: RefusedRow }
  | {
      kind: 'refused';
      key: LocaleKey;
      /** The tender left Planning, so the page's own copy of it is stale. */
      leftPlanning: boolean;
    }
  | { kind: 'failed' };

/**
 * What the import's answer means for the window. Added: the import answers
 * the lines it added, and their numbers say where they went. A refused row
 * keeps the window on Review with the refusal on that row; a refusal of the
 * import as a whole is the window's.
 */
export const importOutcome = (
  response: ImportResponse | undefined,
  ids: readonly string[]
): ImportOutcome => {
  if (!response) return { kind: 'failed' };
  if (response.__typename === 'TenderLineConnector') {
    const added = new Set(ids);
    const numbers = response.nodes
      .filter(line => added.has(line.id))
      .map(line => line.lineNumber);
    if (numbers.length === 0) return { kind: 'failed' };
    return {
      kind: 'added',
      ids: [...ids],
      first: Math.min(...numbers),
      last: Math.max(...numbers),
    };
  }
  const error = response.error;
  switch (error.__typename) {
    case 'ImportTenderLineRejected':
      return {
        kind: 'rejected',
        refused: { index: error.index, error: error.error },
      };
    case 'TenderNotInPlanning':
      return {
        kind: 'refused',
        key: 'tender.items.refusal-not-in-planning',
        leftPlanning: true,
      };
    case 'RecordBelongsToAnotherStore':
      return {
        kind: 'refused',
        key: 'tender.items.refusal-another-store',
        leftPlanning: false,
      };
    case 'RecordNotFound':
      return {
        kind: 'refused',
        key: 'messages.record-not-found',
        leftPlanning: false,
      };
  }
};

/** "41 items added as lines 8 to 48" (OMS-REG-PRCM-ITM-07.12). */
export const importedMessage = (added: Pick<Added, 'ids' | 'first' | 'last'>) =>
  tPlural('tender.items.imported', added.ids.length, {
    first: added.first,
    last: added.last,
  });
