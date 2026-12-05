import { toCsv } from '@/domain/reportFiles';
import { inLineOrder, shownItemDetails, type TenderLine } from './itemsList';

// The Items tab's Export (spec/procurement/items rules § exporting the list):
// one row per line in line-number order, the line number and then the import
// template's columns, so the file can be edited and imported again or used to
// start another tender. The estimated price isn't exported, so it doesn't
// carry over to another tender.

/**
 * The import template's column headings, in the template's order (rules §
 * adding items). The headings are the file format's, the same in every
 * language, so a file exported in one language imports in another.
 */
export const TEMPLATE_HEADINGS = [
  'Item code',
  'Item name',
  'Product specifications',
  'Unit',
  'Preferred pack size',
  'Total quantity',
  'Conditions',
  'Comments',
] as const;

/** The heading of the line number, the export's first column. */
export const LINE_NUMBER_HEADING = 'Line number';

export const itemsExportHeaders = (): string[] => [
  LINE_NUMBER_HEADING,
  ...TEMPLATE_HEADINGS,
];

export const itemsExportRows = (
  lines: readonly TenderLine[]
): Array<Array<string | number | null>> =>
  inLineOrder(lines).map(line => {
    const shown = shownItemDetails(line);
    return [
      line.lineNumber,
      shown.code,
      shown.name,
      shown.specifications,
      shown.unit,
      line.packSize,
      line.totalQuantity,
      line.supplyConditions ?? '',
      line.internalComment ?? '',
    ];
  });

/** The CSV, or null when there is nothing to export. */
export const itemsToCsv = (lines: readonly TenderLine[]): string | null =>
  lines.length === 0
    ? null
    : toCsv(itemsExportHeaders(), itemsExportRows(lines));
