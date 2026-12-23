import type {
  InternalOrderLinesVariables,
  InternalOrderInfoFragment,
} from './internalOrderDetail.generated';

// The internal order's line table reads one page at a time, sorted and
// filtered by the server (contract › server-paginated line table). This file
// holds the pure parts of that read, so they unit-test without a server: the
// variables a page is read with, and the figures that would otherwise need
// every line in the browser.

export type LineSort = NonNullable<InternalOrderLinesVariables['sort']>;
export type LineSortKey = LineSort[number]['key'];
type WireFilter = InternalOrderLinesVariables['filter'];

/**
 * The table's own filters: the item code-or-name search, hide stock over
 * minimum, and hide lines requesting nothing (OMS-REG-REPL-04.105).
 */
export type LineFilter = {
  itemCodeOrName?: { like: string } | null;
  hideOverMinimum?: boolean | null;
  hideZeroRequested?: boolean | null;
};

/**
 * The table's sort. The key is a string, not only the server's keys: a plugin
 * column's sort is keyed by its namespaced id and runs in the browser
 * (spec/plugins sdk-contract › column slot).
 */
export type LineSortState = { key: string; desc: boolean };

/**
 * The line table's view state, kept in the URL (`?query=`) so a sorted,
 * filtered or paged view survives a reload and can be shared.
 */
export type LinesUrlState = {
  filter: LineFilter;
  sort: LineSortState;
  offset: number;
  first: number;
};

/** Item name ascending, the spec's default line order. */
export const DEFAULT_LINE_SORT: LineSortState = {
  key: 'itemName',
  desc: false,
};

// Every server sort key, so a URL or a plugin key can be told apart from one.
// `satisfies` keeps it in step with the schema: a key added there fails here.
const SERVER_SORT_KEYS = {
  itemCode: true,
  itemName: true,
  requestedQuantity: true,
  suggestedQuantity: true,
  supplyQuantity: true,
  approvedQuantity: true,
  comment: true,
  defaultPackSize: true,
  monthsOfStock: true,
  averageMonthlyConsumption: true,
  targetStock: true,
  availableStockOnHand: true,
  stockOnHand: true,
  alreadyIssued: true,
  remainingQuantityToSupply: true,
} satisfies Record<LineSortKey, true>;

export const isServerSortKey = (key: string): key is LineSortKey =>
  Object.hasOwn(SERVER_SORT_KEYS, key);

/**
 * The months of stock a line must be under to show with Hide stock over
 * minimum ticked: the order's minimum, or its target where no minimum is set.
 */
export const monthsThreshold = (
  node: Pick<InternalOrderInfoFragment, 'minMonthsOfStock' | 'maxMonthsOfStock'>
): number =>
  node.minMonthsOfStock > 0 ? node.minMonthsOfStock : node.maxMonthsOfStock;

/**
 * The server filter for the table's filters, narrowed to this order. A filter
 * that is added but empty (a blank search, an unticked box) is left out, so it
 * never reaches the server as a filter matching nothing.
 *
 * Hide stock over minimum keeps the lines whose months of stock (stock ÷ the
 * line's forecast monthly demand) is under the threshold. A line with no stock
 * and no demand has 0 months and shows; one with stock but no demand has no
 * figure and is hidden.
 */
export const wireFilter = (
  requisitionId: string,
  filter: LineFilter,
  threshold: number
): WireFilter => {
  const like = filter.itemCodeOrName?.like.trim();
  return {
    requisitionId: { equalTo: requisitionId },
    ...(like ? { itemCodeOrName: { like } } : {}),
    ...(filter.hideZeroRequested === true
      ? { requestedQuantity: { notEqualTo: 0 } }
      : {}),
    ...(filter.hideOverMinimum === true
      ? { monthsOfStock: { lessThan: threshold } }
      : {}),
  };
};

/**
 * The variables for the line table's read. A server sort key reads one page,
 * sorted there. A plugin column's sort reads every line under the filter, in
 * the default order, for the browser to sort (`page` left out).
 */
export const linesVariables = (
  storeId: string,
  requisitionId: string,
  threshold: number,
  state: Pick<LinesUrlState, 'filter' | 'sort'>,
  page: { offset: number; first: number } | undefined
): InternalOrderLinesVariables => {
  const serverSort = isServerSortKey(state.sort.key);
  const key = serverSort ? state.sort.key : DEFAULT_LINE_SORT.key;
  return {
    storeId,
    requisitionId,
    filter: wireFilter(requisitionId, state.filter, threshold),
    sort: [
      {
        key: key as LineSortKey,
        desc: serverSort ? state.sort.desc : false,
      },
    ],
    // Only the page's own two fields: callers pass the whole URL state.
    ...(serverSort && page
      ? { page: { offset: page.offset, first: page.first } }
      : {}),
  };
};

/**
 * The pricing grand total (rules › indicative pricing): each line's captured
 * price per unit × its requested quantity; a line without a price adds
 * nothing.
 */
export const grandTotal = (
  lines: readonly { pricePerUnit?: number | null; requestedQuantity: number }[]
): number =>
  lines.reduce(
    (sum, line) => sum + (line.pricePerUnit ?? 0) * line.requestedQuantity,
    0
  );
