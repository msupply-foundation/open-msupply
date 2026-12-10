import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The preview card and its footer (spec/central-data/ui-surface.md § preview
 * card). No e2e suite reaches them: the e2e stack isn't a standalone central.
 * Library components are stand-ins that record what renders; the card's own
 * Switch and centralDataLogic are real.
 */

interface AlertProps {
  testId?: string;
  severity: string;
  children: unknown;
}
interface ButtonProps {
  disabled?: boolean;
  'data-testid'?: string;
}

interface CardProps {
  testId?: string;
  actions?: unknown;
}

const shown: {
  alerts: AlertProps[];
  changedRows: number;
  errorTables: number;
  buttons: Record<string, ButtonProps>;
  cards: CardProps[];
  tables: { showRowCount?: boolean }[];
  statusLines: { children?: unknown }[];
} = {
  alerts: [],
  changedRows: 0,
  errorTables: 0,
  buttons: {},
  cards: [],
  tables: [],
  statusLines: [],
};

// Reads a JSX child the stand-ins returned, so conditional content renders.
const resolve = (value: unknown): unknown =>
  typeof value === 'function'
    ? resolve((value as () => unknown)())
    : Array.isArray(value)
      ? value.map(resolve)
      : value;

// Hoisted with the mocks, which run before the rest of the file.
const { passThrough } = vi.hoisted(() => ({
  passThrough: (p: { children?: unknown }) => p.children,
}));

vi.mock('@/ui/layout/Detail/DetailCard', () => ({
  DetailCard: (p: CardProps & { children?: unknown }) => {
    shown.cards.push(p);
    return p.children;
  },
}));
vi.mock('@/ui/layout/CardGrid/CardGrid', () => ({ CardGrid: passThrough }));
vi.mock('@/ui/layout/Stack/Stack', () => ({ Stack: passThrough }));
vi.mock('@/ui/layout/Stack/HStack', () => ({ HStack: passThrough }));
vi.mock('@/ui/layout/ContentFooter/ContentFooter', () => ({
  ContentFooter: passThrough,
}));
vi.mock('@/ui/layout/ContentFooter/ContentFooterActions', () => ({
  ContentFooterActions: passThrough,
}));
vi.mock('@/ui/elements/typography/Text', () => ({
  Text: (p: { role?: string; children?: unknown }) => {
    if (p.role === 'status') shown.statusLines.push(p);
    return p.children;
  },
}));
vi.mock('@/ui/elements/feedback/StatusBadge', () => ({
  StatusBadge: (p: { label: string }) => p.label,
}));
vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (p: ButtonProps) => {
    if (p['data-testid']) shown.buttons[p['data-testid']] = p;
    return 'button';
  },
}));
vi.mock('@/ui/elements/feedback/Alert', () => ({
  Alert: (p: AlertProps) => {
    shown.alerts.push(p);
    return 'alert';
  },
}));
// The changed rows' table sits inside the accordion, which isn't opened, so
// a table that renders is the errors table.
vi.mock('@/ui/elements/accordion/Accordion', () => ({
  Accordion: () => {
    shown.changedRows += 1;
    return 'changed rows';
  },
  AccordionItem: passThrough,
  AccordionTrigger: passThrough,
  AccordionContent: passThrough,
}));
vi.mock('@/ui/elements/table/DataTable', () => ({
  DataTable: (p: { showRowCount?: boolean }) => {
    shown.tables.push(p);
    shown.errorTables += 1;
    return 'table';
  },
}));
vi.mock('@/ui/elements/table/tableHelpers', () => ({
  getCellDefinition: () => ({}),
}));
vi.mock('@/ui/elements/table/createLocalPagination', () => ({
  createLocalPagination: (rows: () => unknown[]) => ({
    rows,
    pagination: () => undefined,
  }),
}));
vi.mock('@/ui/utils/rem', () => ({ remToPx: (rem: number) => rem * 16 }));
vi.mock('@/intl', () => ({
  t: (key: string) => key,
  tPlural: (key: string) => key,
  formatNumber: (n: number) => String(n),
}));

import {
  ImportPreviewCard,
  ImportPreviewFooter,
  type Preview,
} from './ImportPreviewCard';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  shown.alerts = [];
  shown.changedRows = 0;
  shown.errorTables = 0;
  shown.buttons = {};
  shown.cards = [];
  shown.tables = [];
  shown.statusLines = [];
});

const table = (
  table: Preview['summary']['tables'][number]['table'],
  updated: number,
  errorCount: number
) => ({
  table,
  inserted: 0,
  updated,
  deleted: 0,
  unchanged: 2,
  errorCount,
});

/** `more` adds tables after the unit table. */
const preview = (
  updated: number,
  errorCount: number,
  more: ReturnType<typeof table>[] = []
): Preview => ({
  fileId: 'f1',
  fileName: 'units.xlsx',
  summary: {
    __typename: 'CentralDataImportNode',
    tables: [table('UNIT', updated, errorCount), ...more],
    changes: [],
    errors: errorCount
      ? [{ sheet: 'unit', row: 3, column: 'index', message: 'no' }]
      : [],
    errorCount: errorCount + more.reduce((sum, t) => sum + t.errorCount, 0),
  },
});

/** Renders the card and its footer for `p`. */
const open = (p: Preview, rechecked = false, busy = false) =>
  createRoot(d => {
    dispose = d;
    resolve(ImportPreviewCard({ preview: p, rechecked }));
    resolve(
      ImportPreviewFooter({
        preview: p,
        busy,
        downloadingErrors: false,
        onDownloadErrors: () => {},
        onConfirm: () => {},
      })
    );
  });

const alerts = () =>
  shown.alerts.map(alert => [
    alert.severity,
    alert.testId,
    resolve(alert.children),
  ]);

const importDisabled = () =>
  shown.buttons['central-data-confirm-import']!.disabled;

describe('OMS-REG-CDIO-01.212 — the preview card notice', () => {
  it('with changes and no errors, says the upload succeeded and that a problem in any row imports nothing', () => {
    open(preview(1, 0));
    expect(alerts()).toEqual([
      [
        'success',
        'central-data-upload-successful',
        'messages.central-data-upload-successful',
      ],
      [
        'info',
        'central-data-all-or-nothing',
        'messages.central-data-problem-imports-nothing',
      ],
    ]);
    expect(shown.changedRows).toBe(1);
    expect(shown.errorTables).toBe(0);
    expect(importDisabled()).toBe(false);
  });

  it('with nothing to change and no errors, says there is nothing to import', () => {
    open(preview(0, 0));
    expect(alerts()).toEqual([
      [
        'success',
        'central-data-nothing-to-import',
        'messages.central-data-nothing-to-import',
      ],
    ]);
    expect(shown.changedRows).toBe(0);
    expect(shown.errorTables).toBe(0);
    expect(importDisabled()).toBe(true);
  });

  it('with a row error, lists the errors and shows neither notice (OMS-REG-CDIO-01.15, .16)', () => {
    open(preview(1, 1));
    expect(alerts()).toEqual([]);
    expect(shown.changedRows).toBe(0);
    expect(shown.errorTables).toBe(1);
    expect(importDisabled()).toBe(true);
  });
});

describe('OMS-REG-CDIO-01.102 — the preview after an Import whose reply was lost', () => {
  it('with changes left, says nothing was uploaded: only the info notice shows', () => {
    open(preview(1, 0), true);
    expect(alerts()).toEqual([
      [
        'info',
        'central-data-all-or-nothing',
        'messages.central-data-problem-imports-nothing',
      ],
    ]);
    expect(importDisabled()).toBe(false);
  });

  it('with nothing left to change, says so without the upload lead-in', () => {
    open(preview(0, 0), true);
    expect(alerts()).toEqual([
      [
        'success',
        'central-data-nothing-to-import',
        'messages.central-data-nothing-left-to-import',
      ],
    ]);
    expect(importDisabled()).toBe(true);
  });
});

describe('OMS-REG-CDIO-01.217 — the problem count shows once', () => {
  const tableCards = () =>
    shown.cards
      .filter(card => card.testId?.startsWith('central-data-preview-'))
      .map(card => [card.testId, resolve(card.actions) ?? null]);

  it('with one table, only the header badge counts the problems', () => {
    open(preview(0, 1));
    const header = shown.cards.find(
      card => card.testId === 'central-data-preview'
    );
    expect(resolve(header!.actions)).toBe('error.central-data-row-errors');
    expect(tableCards()).toEqual([['central-data-preview-unit', null]]);
    expect(shown.tables.map(t => t.showRowCount)).toEqual([false]);
  });

  it('with several tables, each card counts its own', () => {
    open(preview(0, 1, [table('ITEM', 0, 0)]));
    expect(tableCards()).toEqual([
      ['central-data-preview-unit', 'label.count-problems'],
      ['central-data-preview-item', 'label.no-problems'],
    ]);
  });
});

describe('OMS-REG-CDIO-01.215 — the footer status line', () => {
  const footerStatus = () =>
    shown.statusLines.map(line => resolve(line.children));

  it('says the file is importing while Import runs, beside the busy button', () => {
    open(preview(1, 0), false, true);
    expect(footerStatus()).toEqual(['messages.central-data-importing']);
  });

  it('holds the fix hint with errors, and is mounted but empty otherwise', () => {
    open(preview(0, 1));
    expect(footerStatus()).toEqual(['messages.central-data-fix-and-retry']);
    dispose?.();
    shown.statusLines = [];
    open(preview(1, 0));
    expect(footerStatus()).toEqual(['']);
  });
});
