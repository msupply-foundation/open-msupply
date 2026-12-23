import { stripEmpty } from '@/typeHelpers';
import type { RequisitionDetailLinesVariables } from './requisitionDetail.generated';

// The customer requisition's line table reads one page at a time, sorted and
// filtered by the server (spec/requisitions rules › server-paginated line
// table). This file holds the pure parts of that read, so they unit-test
// without a server: the variables a page is read with, and the two figures
// that would otherwise need every line in the browser.

export type LineSort = NonNullable<RequisitionDetailLinesVariables['sort']>;
export type LineSortKey = LineSort[number]['key'];

/** The table's own filter: the item code-or-name search. */
export type LineFilter = { itemCodeOrName?: { like: string } | null };

/**
 * The line table's view state, kept in the URL (`?query=`) so a sorted,
 * filtered or paged view survives a reload and can be shared.
 */
export type LinesUrlState = {
  filter: LineFilter;
  sort: LineSort;
  offset: number;
  first: number;
};

/** Item name ascending, the spec's default line order (S2 › columns). */
export const DEFAULT_LINE_SORT: LineSort = [{ key: 'itemName', desc: false }];

/**
 * The variables for one page of the line table: the table's filter narrowed to
 * this requisition. An added but empty filter chip is dropped, so it never
 * reaches the server as a filter matching nothing.
 */
export const linesVariables = (
  storeId: string,
  requisitionId: string,
  state: Pick<LinesUrlState, 'filter' | 'sort'>,
  page: { offset: number; first: number }
): RequisitionDetailLinesVariables => ({
  storeId,
  requisitionId,
  filter: {
    ...stripEmpty(state.filter),
    requisitionId: { equalTo: requisitionId },
  },
  sort: state.sort,
  page: { offset: page.offset, first: page.first },
});

/**
 * No line has a supply quantity yet. The read hands back the line with the
 * largest supply quantity, so a zero there (or no line at all) answers for
 * every line.
 */
export const noSupplyYet = (
  topSupply: readonly { supplyQuantity: number }[]
): boolean => (topSupply[0]?.supplyQuantity ?? 0) <= 0;

/**
 * The pricing grand total (rules › pricing): each line's captured price per
 * unit × its units to supply; a line without a price adds nothing.
 */
export const grandTotal = (
  lines: readonly { pricePerUnit?: number | null; supplyQuantity: number }[]
): number =>
  lines.reduce(
    (sum, line) => sum + (line.pricePerUnit ?? 0) * line.supplyQuantity,
    0
  );
