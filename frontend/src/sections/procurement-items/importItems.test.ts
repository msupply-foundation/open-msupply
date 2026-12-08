import { createRoot } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { tPlural } from '@/intl';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import commonFr from '@/intl/locales/fr/common.json';
import { parseCsv } from '@/domain/reportFiles';
import {
  blockedMessage,
  canAdd,
  checkTexts,
  fileRows,
  hasIssues,
  importedMessage,
  importInput,
  importOutcome,
  ISSUE_HEADINGS,
  issueRows,
  itemFinder,
  problemCount,
  loadStoreItems,
  readFileTable,
  readyTone,
  reviewRows,
  reviewSummary,
  rowTone,
  tableFromCsv,
  templateCsv,
  type ImportResponse,
  type ReviewRow,
  type StoreItem,
} from './importItems';
import { createImportWindow, type ImportWindowOptions } from './importWindow';
import { canChangeLines, type TenderLine } from './itemsList';
import { itemsToCsv } from './itemsToCsv';
import type { ImportTenderLinesVariables } from './tenderItems.generated';

setDictionaries({ en: commonEn });
setLocale('en');

// ── Fixtures ───────────────────────────────────────────────────────────────

const ITEMS: StoreItem[] = [
  { id: 'amox', code: 'AMO250', name: 'Amoxicillin 250mg', unitName: 'Tab' },
  { id: 'para', code: 'PAR500', name: 'Paracetamol 500mg', unitName: 'Tab' },
  { id: 'orsx', code: 'ORS01', name: 'Oral rehydration salts', unitName: null },
  { id: 'ibup', code: 'IBU200', name: 'Ibuprofen 200mg', unitName: 'Tab' },
];

/** Two lines already on the tender: Amoxicillin on line 1. */
const LINES: Pick<TenderLine, 'id' | 'itemId' | 'lineNumber'>[] = [
  { id: 'old-1', itemId: 'amox', lineNumber: 1 },
  { id: 'old-2', itemId: 'other', lineNumber: 2 },
];

const HEADINGS =
  'Item code,Item name,Product specifications,Unit,Preferred pack size,Total quantity,Conditions,Comments';

let counter = 0;
const newId = () => `id-${++counter}`;

/** A CSV file's rows as the review checks them. */
const review = (
  csv: string,
  lines: Pick<TenderLine, 'itemId' | 'lineNumber'>[] = LINES
): ReviewRow[] => {
  const table = tableFromCsv(csv);
  const read = fileRows(table);
  if (read === 'noCodeColumn') throw new Error('no code column');
  return reviewRows(read, table.decimalComma, itemFinder(ITEMS), lines, newId);
};

const clean = [
  HEADINGS,
  'PAR500,Paracetamol 500mg,,Tab,100,1000,Shelf life 24 months,Urgent',
  'ORS01,Oral rehydration salts,,,10,250,,',
].join('\r\n');

const connector = (
  nodes: Array<Pick<TenderLine, 'id' | 'lineNumber'>>
): ImportResponse => ({
  __typename: 'TenderLineConnector',
  totalCount: nodes.length,
  nodes: nodes as TenderLine[],
});

/** A file the window's reader hands over as it is. */
const csvFile = (text: string, name = 'items.csv') =>
  new File([text], name, { type: 'text/csv' });

const windowWith = (overrides: Partial<ImportWindowOptions> = {}) => {
  const onImported = vi.fn();
  const refetch = vi.fn();
  const refetchTender = vi.fn();
  const send = vi.fn(
    async (): Promise<ImportResponse | undefined> => undefined
  );
  const options: ImportWindowOptions = {
    storeId: 'store',
    tenderId: 'tender',
    lines: () => LINES,
    loadItems: async () => ITEMS,
    send,
    onImported,
    refetch,
    refetchTender,
    newId,
    ...overrides,
  };
  const state = createRoot(() => createImportWindow(options));
  return {
    state,
    onImported,
    refetch,
    refetchTender,
    send: options.send as typeof send,
  };
};

// ── Importing (OMS-REG-PRCM-ITM-07) ─────────────────────────────────────────

describe('OMS-REG-PRCM-ITM-07.1 the template downloads blank with the template columns', () => {
  it('is one heading row with the eight columns, in order, and no rows', () => {
    const table = parseCsv(templateCsv());
    expect(table).toEqual([
      [
        'Item code',
        'Item name',
        'Product specifications',
        'Unit',
        'Preferred pack size',
        'Total quantity',
        'Conditions',
        'Comments',
      ],
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-07.2 a file is read by its column headings', () => {
  it('reads the columns by heading in any order, case and spacing', () => {
    const rows = review(
      [
        ' total QUANTITY ,Comments,item code,Preferred pack size',
        '1000,Urgent,PAR500,100',
      ].join('\n')
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      itemCode: 'PAR500',
      packSize: 100,
      totalQuantity: 1000,
      internalComment: 'Urgent',
    });
  });

  it('finds the item code heading by the same matching, spaces and _ alike', () => {
    for (const heading of ['Item  code', ' ITEM_CODE ', 'item _ code']) {
      const rows = review(
        [
          `${heading},Preferred pack size,Total quantity`,
          'PAR500,100,1000',
        ].join('\n')
      );
      expect(rows.map(row => row.itemCode)).toEqual(['PAR500']);
    }
  });

  it("reads legacy mSupply's template headings", () => {
    const rows = review(
      [
        'Item_code,Item_name,Unit,Pack size,Total quantity (units),Condition,Comment',
        'PAR500,Paracetamol 500mg,Tab,100,1000,Cold chain,Check stock',
      ].join('\n')
    );
    expect(rows[0]).toMatchObject({
      item: ITEMS[1],
      packSize: 100,
      totalQuantity: 1000,
      supplyConditions: 'Cold chain',
      internalComment: 'Check stock',
      problems: [],
    });
  });

  it('reads a list exported from another tender, ignoring its line numbers', () => {
    const exported = itemsToCsv([
      {
        id: 'l1',
        tenderId: 't',
        lineNumber: 7,
        itemId: 'para',
        itemCode: 'PAR500',
        itemName: 'Paracetamol 500mg',
        unitName: 'Tab',
        productSpecifications: null,
        packSize: 100,
        numberOfPacks: 10,
        totalQuantity: 1000,
        supplyConditions: 'Shelf life',
        internalComment: null,
        estimatedPricePerUnit: null,
        isIncomplete: false,
        isDuplicate: false,
        duplicateLineNumbers: [],
      },
    ]);
    const rows = review(exported ?? '', []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      row: 2,
      itemCode: 'PAR500',
      packSize: 100,
      totalQuantity: 1000,
      supplyConditions: 'Shelf life',
      problems: [],
      flags: [],
    });
  });

  it('finds the headings under a banner, and reads a decimal comma in a ; file', () => {
    const rows = review(
      [
        'Tender items',
        'Item code;Preferred pack size;Total quantity',
        'PAR500;0,5;2,5',
      ].join('\n')
    );
    expect(rows[0]).toMatchObject({ row: 3, packSize: 0.5, numberOfPacks: 5 });
  });

  it('reads a CSV file, and refuses an Excel workbook as unreadable', async () => {
    const table = await readFileTable(csvFile(clean));
    expect(table?.cells[1]?.[0]).toBe('PAR500');
    expect(await readFileTable(new File(['PK'], 'items.xlsx'))).toBeUndefined();
  });

  it('says an Excel workbook could not be read, names CSV as the way to save it, and reviews nothing', async () => {
    const { state } = windowWith();
    await state.upload(new File(['PK'], 'items.xlsx'));
    expect(state.uploadError()).toBe(
      'items.xlsx could not be read. Save it as a CSV file.'
    );
    expect(state.step()).toBe('upload');
  });
});

describe('OMS-REG-PRCM-ITM-07.3 a file with no item code column is reported and nothing reviewed', () => {
  it('finds no rows without an item code heading', () => {
    expect(fileRows(tableFromCsv('Name,Pack size\nParacetamol,100'))).toBe(
      'noCodeColumn'
    );
  });

  it('finds no rows under a heading with nothing beneath it', () => {
    expect(fileRows(tableFromCsv(`${HEADINGS}\r\n,,,,,,,\r\n`))).toBe(
      'noCodeColumn'
    );
  });

  it('reports the file by name and stays on Upload', async () => {
    const { state } = windowWith();
    await state.upload(csvFile('Name,Pack size\nParacetamol,100', 'list.csv'));
    expect(state.uploadError()).toBe(
      'list.csv: no rows found under an "Item code" column heading.'
    );
    expect(state.step()).toBe('upload');
    expect(state.rows()).toEqual([]);
    expect(state.addable()).toBe(false);
  });
});

describe('OMS-REG-PRCM-ITM-07.4 adding the reviewed rows adds one line for each row', () => {
  it('sends one line per row, each under its own id', () => {
    const rows = review(clean);
    const input = importInput('tender', 'items.csv', rows);
    expect(input.tenderId).toBe('tender');
    expect(input.fileName).toBe('items.csv');
    expect(input.lines.map(line => line.itemId)).toEqual(['para', 'orsx']);
    expect(new Set(input.lines.map(line => line.id)).size).toBe(2);
  });

  it('sends the import once from Review, with the same ids on a retry', async () => {
    const { state, send } = windowWith();
    await state.upload(csvFile(clean));
    await state.add();
    await state.add();
    expect(send).toHaveBeenCalledTimes(2);
    const [first, second] = send.mock.calls as unknown as Array<
      [string, { lines: Array<{ id: string }> }]
    >;
    expect(first?.[1].lines).toHaveLength(2);
    expect(second?.[1].lines.map(line => line.id)).toEqual(
      first?.[1].lines.map(line => line.id)
    );
  });
});

describe('OMS-REG-PRCM-ITM-07.5 added lines are numbered after the existing lines, in file order', () => {
  it('sends the rows in the file order', () => {
    const rows = review(
      [HEADINGS, 'ORS01,,,,10,20,,', 'PAR500,,,,10,20,,'].join('\n')
    );
    expect(importInput('t', 'f', rows).lines.map(line => line.itemId)).toEqual([
      'orsx',
      'para',
    ]);
  });

  it('reads where the new lines went from the lines the import answers', () => {
    const outcome = importOutcome(
      connector([
        { id: 'new-a', lineNumber: 3 },
        { id: 'new-b', lineNumber: 4 },
      ]),
      ['new-a', 'new-b']
    );
    expect(outcome).toMatchObject({ kind: 'added', first: 3, last: 4 });
  });
});

describe('OMS-REG-PRCM-ITM-07.6 each line has its row’s pack size, total, conditions and comment, with its packs', () => {
  it('carries the quantity with the packs worked out, the conditions and the comment', () => {
    const [paracetamol, ors] = importInput('t', 'f', review(clean)).lines;
    expect(paracetamol).toMatchObject({
      quantity: { packSize: 100, numberOfPacks: 10, totalQuantity: 1000 },
      supplyConditions: 'Shelf life 24 months',
      internalComment: 'Urgent',
    });
    expect(ors).toMatchObject({
      quantity: { packSize: 10, numberOfPacks: 25, totalQuantity: 250 },
      supplyConditions: null,
      internalComment: null,
    });
  });

  it('sends no estimated price', () => {
    const [line] = importInput('t', 'f', review(clean)).lines;
    expect(line).not.toHaveProperty('estimatedPricePerUnit');
  });
});

describe('OMS-REG-PRCM-ITM-07.7 a total that is not whole packs is rounded up', () => {
  it('rounds the packs up and makes the total pack size × packs', () => {
    const [row] = review([HEADINGS, 'PAR500,,,,10,25,,'].join('\n'));
    expect(row).toMatchObject({
      packSize: 10,
      numberOfPacks: 3,
      totalQuantity: 30,
    });
    expect(importInput('t', 'f', [row!]).lines[0]?.quantity).toEqual({
      packSize: 10,
      numberOfPacks: 3,
      totalQuantity: 30,
    });
  });

  it('counts a fractional pack size within a millionth as whole packs', () => {
    const [row] = review([HEADINGS, 'PAR500,,,,0.1,1.1,,'].join('\n'));
    expect(row).toMatchObject({ numberOfPacks: 11, totalQuantity: 1.1 });
  });
});

describe('OMS-REG-PRCM-ITM-07.8 adding is all or nothing', () => {
  const rejected: ImportResponse = {
    __typename: 'ImportTenderLinesError',
    error: {
      __typename: 'ImportTenderLineRejected',
      description: 'Row 1 rejected',
      index: 1,
      id: 'x',
      error: {
        __typename: 'TenderLineInvalidQuantity',
        description: 'Number of packs too large',
        problem: 'NUMBER_OF_PACKS_TOO_LARGE',
      },
    },
  };

  it('keeps the window on Review with the refusal on its row, and adds nothing', async () => {
    const { state, onImported } = windowWith({ send: async () => rejected });
    await state.upload(csvFile(clean));
    await state.add();
    expect(onImported).not.toHaveBeenCalled();
    expect(state.step()).toBe('review');
    const [first, second] = state.rows();
    expect(state.refusalOf(first!)).toBeUndefined();
    const refusal = state.refusalOf(second!);
    expect(refusal?.__typename).toBe('TenderLineInvalidQuantity');
    expect(checkTexts(second!, refusal)).toEqual(['Too many packs']);
    expect(rowTone(second!, true)).toBe('error');
    expect(state.notice()).toEqual({
      kind: 'refused',
      message: 'Too many packs',
      fixFile: true,
    });
    expect(state.addable()).toBe(false);
  });

  it('words the refusal from the app’s own text, not the server’s', () => {
    const outcome = importOutcome(rejected, ['a', 'b']);
    expect(outcome.kind).toBe('rejected');
    if (outcome.kind !== 'rejected') return;
    const [row] = review(clean);
    expect(checkTexts(row!, outcome.refused.error).join(' ')).not.toContain(
      'Number of packs too large'
    );
  });

  it('re-reads the list when an earlier attempt already added the lines', async () => {
    const { state, refetch } = windowWith({
      send: async () => ({
        __typename: 'ImportTenderLinesError',
        error: {
          __typename: 'ImportTenderLineRejected',
          description: '',
          index: 0,
          id: 'x',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        },
      }),
    });
    await state.upload(csvFile(clean));
    await state.add();
    expect(refetch).toHaveBeenCalledOnce();
  });
});

describe('OMS-REG-PRCM-ITM-07.9 adding rows to a confirmed tender is rejected', () => {
  it('has Add items disabled, so no import, once the tender is confirmed', () => {
    expect(canChangeLines('PLANNING', true)).toBe(true);
    expect(canChangeLines('CONFIRMED', true)).toBe(false);
  });

  const wholeRefusal = (
    error:
      'TenderNotInPlanning' | 'RecordBelongsToAnotherStore' | 'RecordNotFound'
  ): ImportResponse => ({
    __typename: 'ImportTenderLinesError',
    error: { __typename: error, description: '' },
  });

  it('shows the refusal as the window’s one notice and adds nothing', async () => {
    const { state, onImported } = windowWith({
      send: async () => wholeRefusal('TenderNotInPlanning'),
    });
    await state.upload(csvFile(clean));
    expect(state.notice()).toEqual({ kind: 'ready' });
    await state.add();
    expect(onImported).not.toHaveBeenCalled();
    expect(state.step()).toBe('review');
    expect(state.notice()).toEqual({
      kind: 'refused',
      message:
        'The tender is no longer in Planning, so only the internal comment can change.',
      fixFile: false,
    });
  });

  it('re-reads the tender, so the page behind the window shows it left Planning', async () => {
    const { state, refetchTender } = windowWith({
      send: async () => wholeRefusal('TenderNotInPlanning'),
    });
    await state.upload(csvFile(clean));
    await state.add();
    expect(refetchTender).toHaveBeenCalledOnce();
  });

  it.each(['RecordBelongsToAnotherStore', 'RecordNotFound'] as const)(
    'leaves the tender alone after %s, which says nothing of its status',
    async error => {
      const { state, refetchTender } = windowWith({
        send: async () => wholeRefusal(error),
      });
      await state.upload(csvFile(clean));
      await state.add();
      expect(refetchTender).not.toHaveBeenCalled();
    }
  );

  it.each([
    'TenderNotInPlanning',
    'RecordBelongsToAnotherStore',
    'RecordNotFound',
  ] as const)(
    'disables Add after %s, which a retry would meet again',
    async error => {
      const { state, send } = windowWith({
        send: vi.fn(async () => wholeRefusal(error)),
      });
      await state.upload(csvFile(clean));
      await state.add();
      expect(state.notice().kind).toBe('refused');
      expect(state.addable()).toBe(false);
      await state.add();
      expect(send).toHaveBeenCalledOnce();
    }
  );

  it('keeps Add enabled after a failure, which a retry can get past', async () => {
    const { state, send } = windowWith();
    await state.upload(csvFile(clean));
    await state.add();
    expect(state.notice()).toEqual({
      kind: 'refused',
      message: commonEn['messages.unknown-error'],
      fixFile: false,
    });
    expect(state.addable()).toBe(true);
    await state.add();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('can add again once the file is read again', async () => {
    const { state } = windowWith({
      send: async () => wholeRefusal('TenderNotInPlanning'),
    });
    await state.upload(csvFile(clean));
    await state.add();
    state.back();
    await state.upload(csvFile(clean));
    expect(state.notice()).toEqual({ kind: 'ready' });
    expect(state.addable()).toBe(true);
  });
});

describe('OMS-REG-PRCM-ITM-07.10 importing doesn’t change or remove existing lines', () => {
  it('sends only new lines, none under an existing line’s id', async () => {
    const { state, send } = windowWith();
    // Amoxicillin is already on the tender, as line 1.
    await state.upload(
      csvFile([clean, 'AMO250,Amoxicillin 250mg,,Tab,10,100,,'].join('\r\n'))
    );
    expect(state.addable()).toBe(true);
    await state.add();
    const [, input] = send.mock.calls[0] as unknown as [
      string,
      ImportTenderLinesVariables['input'],
    ];
    const ids = input.lines.map(line => line.id);
    expect(ids).toEqual(state.rows().map(row => row.id));
    expect(new Set(ids).size).toBe(3);
    for (const line of LINES) expect(ids).not.toContain(line.id);
  });

  it('takes the added lines from the answer, and only those', () => {
    const outcome = importOutcome(
      connector([
        { id: 'old-1', lineNumber: 1 },
        { id: 'old-2', lineNumber: 2 },
        { id: 'new-a', lineNumber: 3 },
        { id: 'new-b', lineNumber: 4 },
      ]),
      ['new-a', 'new-b']
    );
    expect(outcome).toEqual({
      kind: 'added',
      ids: ['new-a', 'new-b'],
      first: 3,
      last: 4,
    });
  });
});

describe('OMS-REG-PRCM-ITM-07.12 after adding, a message says which line numbers the new lines took', () => {
  it('names the first and last line', () => {
    expect(importedMessage({ ids: ['a', 'b', 'c'], first: 3, last: 5 })).toBe(
      '3 items added as lines 3 to 5'
    );
    expect(importedMessage({ ids: ['a'], first: 8, last: 8 })).toBe(
      '1 item added as line 8'
    );
  });

  it('hands the added lines and their numbers to the tab', async () => {
    const { state, onImported } = windowWith({
      send: async (_store, input) =>
        connector([
          ...input.lines.map((line, index) => ({
            id: line.id,
            lineNumber: 3 + index,
          })),
        ]),
    });
    await state.upload(csvFile(clean));
    await state.add();
    expect(onImported).toHaveBeenCalledWith(
      expect.objectContaining({ first: 3, last: 4 })
    );
  });
});

// ── Reviewing (OMS-REG-PRCM-ITM-08) ─────────────────────────────────────────

const problemFile = [
  HEADINGS,
  ',Paracetamol 500mg,,,100,1000,,',
  'NOPE,Missing item,,,100,1000,,',
  'PAR500,,,,ten,1000,,',
  'ORS01,,,,100,,,',
].join('\n');

describe('OMS-REG-PRCM-ITM-08.1 a row with no item code reads "No item code"', () => {
  it('says so and is tinted as an error', () => {
    const [row] = review(problemFile);
    expect(row?.problems).toEqual(['noItemCode']);
    expect(checkTexts(row!)).toEqual(['No item code']);
    expect(rowTone(row!, false)).toBe('error');
  });
});

describe('OMS-REG-PRCM-ITM-08.2 a code matching no visible item reads "No item found"', () => {
  it('says so, and keeps the file’s name to show', () => {
    const row = review(problemFile)[1];
    expect(row?.problems).toEqual(['noItemFound']);
    expect(row?.fileName).toBe('Missing item');
    expect(checkTexts(row!)).toEqual(['No item found']);
  });

  it('matches a code in another case when only one item has it', () => {
    expect(itemFinder(ITEMS)('par500')?.id).toBe('para');
    const twins = itemFinder([
      { id: 'a', code: 'ab', name: '', unitName: null },
      { id: 'b', code: 'AB', name: '', unitName: null },
    ]);
    expect(twins('AB')?.id).toBe('b');
    expect(twins('Ab')).toBeUndefined();
  });

  it('reads every page of the store’s items', async () => {
    const fetchPage = vi.fn(async (offset: number) => ({
      __typename: 'ItemConnector' as const,
      totalCount: ITEMS.length,
      nodes: offset === 0 ? ITEMS.slice(0, 2) : ITEMS.slice(2),
    }));
    expect(await loadStoreItems(fetchPage)).toEqual(ITEMS);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(await loadStoreItems(async () => undefined)).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-08.14 a row with a total and no pack size can be imported', () => {
  const [row] = review([HEADINGS, 'PAR500,,,,,1000,,'].join('\n'), []);

  it('has no problem, so Add is enabled', () => {
    expect(row?.problems).toEqual([]);
    expect(canAdd([row!], undefined)).toBe(true);
    expect(reviewSummary([row!])).toMatchObject({ blocked: 0, problems: [] });
  });

  it('says suppliers may quote any pack, without tinting the row or exporting it', () => {
    expect(checkTexts(row!)).toEqual([
      'No pack size: suppliers may quote any pack',
    ]);
    expect(rowTone(row!, false)).toBeUndefined();
    expect(hasIssues([row!])).toBe(false);
    expect(issueRows([row!])).toEqual([]);
  });

  it('says nothing about the pack on a row whose item isn’t found', () => {
    const [unknown] = review([HEADINGS, 'NOPE,,,,,1000,,'].join('\n'), []);
    expect(checkTexts(unknown!)).toEqual(['No item found']);
  });

  it('still needs a total, and then says nothing about the pack', () => {
    const [noTotal] = review([HEADINGS, 'PAR500,,,,,,,'].join('\n'), []);
    expect(noTotal?.problems).toEqual(['noTotalUnits']);
    expect(canAdd([noTotal!], undefined)).toBe(false);
    // "suppliers may quote any pack" would read as fine on a row that is
    // blocked: the row shows only what stops it.
    expect(checkTexts(noTotal!)).toEqual(['No total units']);
  });
});

describe('OMS-REG-PRCM-ITM-07.13 a row with a total and no pack size is added as a total-quantity-only line', () => {
  it('sends the total with no pack size and no number of packs', () => {
    const rows = review([HEADINGS, 'PAR500,,,,,1000,,'].join('\n'), []);
    expect(importInput('tender-1', 'items.csv', rows).lines).toEqual([
      {
        id: rows[0]!.id,
        itemId: 'para',
        quantity: { packSize: null, numberOfPacks: null, totalQuantity: 1000 },
        supplyConditions: null,
        internalComment: null,
      },
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-08.4 a row with no total reads "No total units"', () => {
  it('says so', () => {
    const row = review(problemFile)[3];
    expect(row?.problems).toEqual(['noTotalUnits']);
    expect(checkTexts(row!)).toEqual(['No total units']);
  });
});

describe('OMS-REG-PRCM-ITM-08.5 a pack size or total that isn’t a number above zero can’t be imported', () => {
  it.each([
    ['0', '1000', 'invalidPackSize'],
    ['-5', '1000', 'invalidPackSize'],
    ['ten', '1000', 'invalidPackSize'],
    ['10', '0', 'noTotalUnits'],
    ['10', '-1', 'noTotalUnits'],
    ['10', 'lots', 'noTotalUnits'],
  ])('pack size %s, total %s', (packSize, total, problem) => {
    const [row] = review(
      [HEADINGS, `PAR500,,,,${packSize},${total},,`].join('\n')
    );
    expect(row?.problems).toEqual([problem]);
    expect(canAdd([row!], undefined)).toBe(false);
  });

  it('puts the file’s value in the issues file', () => {
    const [row] = review([HEADINGS, 'PAR500,,,,ten,1000,,'].join('\n'));
    expect(issueRows([row!])).toEqual([
      [2, 'PAR500', 'Pack size must be a number above 0', 'ten', ''],
    ]);
  });
});

describe('OMS-REG-PRCM-ITM-08.7 while a row can’t be imported, the notice counts each problem and Add is disabled', () => {
  it('counts the rows that can’t be imported and each problem', () => {
    const rows = review(
      [problemFile, 'NOPE2,,,,,,,', 'PAR500,,,,10,20,,'].join('\n')
    );
    const summary = reviewSummary(rows);
    expect(summary).toMatchObject({ rows: 6, blocked: 5 });
    expect(summary.problems).toEqual([
      { problem: 'noItemCode', count: 1 },
      { problem: 'noItemFound', count: 2 },
      { problem: 'invalidPackSize', count: 1 },
      { problem: 'noTotalUnits', count: 2 },
    ]);
    expect(canAdd(rows, undefined)).toBe(false);
  });

  it('counts the file’s rows in the notice, one row or many', () => {
    expect(blockedMessage('items.csv', { rows: 1, blocked: 1 })).toBe(
      'items.csv has 1 row. 1 cannot be imported:'
    );
    expect(blockedMessage('items.csv', { rows: 6, blocked: 5 })).toBe(
      'items.csv has 6 rows. 5 cannot be imported:'
    );
  });

  it('counts the rows that can’t be imported, one or many, in a file of many rows', () => {
    expect(blockedMessage('items.csv', { rows: 6, blocked: 1 })).toBe(
      'items.csv has 6 rows. 1 cannot be imported:'
    );
    expect(blockedMessage('items.csv', { rows: 6, blocked: 2 })).toBe(
      'items.csv has 6 rows. 2 cannot be imported:'
    );
  });

  it('gives each count its own plural, where the verb agrees with it', () => {
    // English reads the same for one row or many; French doesn't, so it shows
    // whether the rows that can't be imported have a plural of their own.
    setDictionaries({ en: commonEn, fr: commonFr });
    setLocale('fr');
    try {
      expect(blockedMessage('items.csv', { rows: 6, blocked: 1 })).toBe(
        'items.csv contient 6 lignes. 1 ne peut pas être importée :'
      );
      expect(blockedMessage('items.csv', { rows: 6, blocked: 2 })).toBe(
        'items.csv contient 6 lignes. 2 ne peuvent pas être importées :'
      );
    } finally {
      setDictionaries({ en: commonEn });
      setLocale('en');
    }
  });

  it('words each count line by its problem', () => {
    const rows = review(
      [
        problemFile,
        'NOPE2,,,,10,20,,',
        'NOPE3,,,,10,20,,',
        'PAR500,,,,0,1000,,',
      ].join('\n')
    );
    expect(reviewSummary(rows).problems.map(problemCount)).toEqual([
      '1 with no item code',
      '3 with no item found',
      "2 with a pack size that isn't a number above 0",
      '1 with no total units',
    ]);
  });

  it('disables Add items in the window', async () => {
    const { state, send } = windowWith();
    await state.upload(csvFile(problemFile));
    expect(state.step()).toBe('review');
    expect(state.addable()).toBe(false);
    await state.add();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('OMS-REG-PRCM-ITM-08.8 Back returns to the upload step', () => {
  it('leaves Review for Upload with nothing to add', async () => {
    const { state } = windowWith();
    await state.upload(csvFile(problemFile));
    state.back();
    expect(state.step()).toBe('upload');
    expect(state.rows()).toEqual([]);
    expect(state.addable()).toBe(false);
  });

  it('reviews the fixed file uploaded after Back', async () => {
    const { state } = windowWith();
    await state.upload(csvFile(problemFile));
    state.back();
    await state.upload(csvFile(clean));
    expect(state.step()).toBe('review');
    expect(state.addable()).toBe(true);
  });
});

describe('OMS-REG-PRCM-ITM-08.9 a file whose every row can be imported is ready to add', () => {
  it('has nothing blocked, and Add is enabled', async () => {
    const rows = review(clean);
    expect(reviewSummary(rows)).toMatchObject({
      rows: 2,
      blocked: 0,
      differ: 0,
    });
    expect(canAdd(rows, undefined)).toBe(true);
    const { state } = windowWith();
    await state.upload(csvFile(clean));
    expect(state.addable()).toBe(true);
    expect(checkTexts(state.rows()[0]!)).toEqual(['OK']);
  });
});

describe('OMS-REG-PRCM-ITM-08.10 a name or unit different from the item’s is flagged with the file’s value', () => {
  const rows = () =>
    review(
      [
        HEADINGS,
        'PAR500,Paracetamol 500 mg tablets,Film coated,Box,100,1000,,',
        'ORS01,,Sachets,Sachet,10,20,,',
      ].join('\n'),
      []
    );

  it('flags each difference with the file’s value, and can be imported', () => {
    const [paracetamol] = rows();
    expect(checkTexts(paracetamol!)).toEqual([
      'Name differs. In the file: Paracetamol 500 mg tablets',
      'Unit differs. In the file: Box',
    ]);
    expect(rowTone(paracetamol!, false)).toBe('warning');
    expect(canAdd(rows(), undefined)).toBe(true);
    expect(reviewSummary(rows()).differ).toBe(1);
  });

  it('flags nothing against a value mSupply doesn’t hold', () => {
    // The item has no unit, and no item holds product specifications yet.
    const ors = rows()[1];
    expect(ors?.flags).toEqual([]);
    expect(checkTexts(ors!)).toEqual(['OK']);
  });
});

describe('OMS-REG-PRCM-ITM-08.18 when every row can be imported and some differ from the item list, the notice is a warning', () => {
  const differing = [HEADINGS, 'PAR500,Paracetamol tablets,,Box,100,1000,,'];

  it('is a warning while a row differs, and a success when every row is clean', () => {
    expect(readyTone(reviewSummary(review(differing.join('\n'), [])))).toBe(
      'warning'
    );
    expect(readyTone(reviewSummary(review(clean)))).toBe('success');
  });

  it('stays a success for a row with no pack size or one already on the tender', () => {
    const rows = review(
      [HEADINGS, 'PAR500,,,,,1000,,', 'AMO250,,,,10,20,,'].join('\n')
    );
    expect(readyTone(reviewSummary(rows))).toBe('success');
  });

  it('names the unit and says suppliers see the item as saved in mSupply', () => {
    expect(tPlural('tender.items.import-differ-as-saved', 2)).toBe(
      "2 differ from the item list: suppliers see the item's name, unit and specifications as saved in mSupply. Export the issues to ask for an item to be updated."
    );
    expect(tPlural('tender.items.import-differ-as-saved', 1)).toMatch(
      /^1 differs from the item list: suppliers see the item's name, unit and/
    );
  });
});

describe('OMS-REG-PRCM-ITM-08.11 an item already on the tender is flagged, and can be imported', () => {
  it('flags the row, and imports it', () => {
    const [row] = review([HEADINGS, 'AMO250,,,,10,20,,'].join('\n'));
    expect(checkTexts(row!)).toEqual(['Already on this tender']);
    expect(rowTone(row!, false)).toBe('warning');
    expect(canAdd([row!], undefined)).toBe(true);
  });

  it('flags a row repeating another row’s item with the line it takes, and imports both', () => {
    const rows = review(
      [
        HEADINGS,
        'PAR500,,,,10,20,,',
        'ORS01,,,,10,20,,',
        'PAR500,,,,50,100,,',
      ].join('\n')
    );
    // Two lines are on the tender, so the rows become lines 3, 4 and 5.
    expect(checkTexts(rows[0]!)).toEqual(['Also on line 5']);
    expect(checkTexts(rows[2]!)).toEqual(['Also on line 3']);
    expect(checkTexts(rows[1]!)).toEqual(['OK']);
    expect(canAdd(rows, undefined)).toBe(true);
  });
});

describe('OMS-REG-PRCM-ITM-08.12 Export issues lists each problem and flag beside mSupply’s value', () => {
  it('has the row, item code, issue, file value and mSupply value of each', () => {
    const rows = review(
      [
        problemFile,
        'IBU200,Ibuprofen tabs,,Box,10,20,,',
        'AMO250,,,,10,20,,',
      ].join('\n')
    );
    expect([...ISSUE_HEADINGS]).toEqual([
      'Row',
      'Item code',
      'Issue',
      'File value',
      'mSupply value',
    ]);
    expect(issueRows(rows)).toEqual([
      [2, '', 'No item code', '', ''],
      [3, 'NOPE', 'No item found', 'NOPE', ''],
      [4, 'PAR500', 'Pack size must be a number above 0', 'ten', ''],
      [5, 'ORS01', 'No total units', '', ''],
      [
        6,
        'IBU200',
        'Name differs. In the file: Ibuprofen tabs',
        'Ibuprofen tabs',
        'Ibuprofen 200mg',
      ],
      [6, 'IBU200', 'Unit differs. In the file: Box', 'Box', 'Tab'],
      [7, 'AMO250', 'Already on this tender', 'AMO250', '1'],
    ]);
  });

  it('has nothing for a clean file', () => {
    expect(issueRows(review(clean))).toEqual([]);
  });
});

describe('OMS-REG-PRCM-ITM-08.13 a line from a row with a different name shows the item’s own name', () => {
  it('sends the item, not the file’s name, so the line shows the item’s', () => {
    const [row] = review(
      [HEADINGS, 'PAR500,Paracetamol tabs,,,10,20,,'].join('\n'),
      []
    );
    expect(row?.item?.name).toBe('Paracetamol 500mg');
    const [line] = importInput('t', 'f', [row!]).lines;
    expect(line?.itemId).toBe('para');
    expect(JSON.stringify(line)).not.toContain('Paracetamol tabs');
  });
});
