// The stock list's one sort, read for either list (spec/stock S1 › grouped
// view). The URL carries a single { key, desc } whichever list is showing; this
// turns it into what each query takes. Grouped, a column's sort orders the
// GROUPS when a group has a figure for it (its item's name or code, or one of
// its totals) and the lines WITHIN each group otherwise — a group has no one
// expiry or batch to sort by.
import type {
  StockLineGroupsVariables,
  StockLinesVariables,
} from './stock.generated';

export type LineSort = NonNullable<StockLinesVariables['sort']>[number];
export type GroupSort = NonNullable<StockLineGroupsVariables['sort']>[number];

// The keys only the grouped list sorts by: per-item totals for the SOH,
// Available stock and Total columns. A line's own figure for these is worked
// out in the browser (packs × pack size, packs × cost), so the flat list can't
// sort by them.
const GROUP_TOTAL_KEYS = [
  'stockOnHand',
  'availableStockOnHand',
  'totalValue',
] as const satisfies readonly GroupSort['key'][];
type GroupTotalKey = (typeof GROUP_TOTAL_KEYS)[number];

export type ListSortKey = LineSort['key'] | GroupTotalKey;
export type ListSort = { key: ListSortKey; desc?: boolean | null };

const isGroupTotalKey = (key: ListSortKey): key is GroupTotalKey =>
  (GROUP_TOTAL_KEYS as readonly string[]).includes(key);

// Within a group, the batch that expires first comes first, as an outbound
// would pick it — unless the user sorted by a line's own column.
const DEFAULT_LINE_SORT: LineSort[] = [{ key: 'expiryDate', desc: false }];
const DEFAULT_GROUP_SORT: GroupSort[] = [{ key: 'itemName', desc: false }];

/**
 * The flat list's sort. A group total has no meaning for one line, so a sort
 * left over from the grouped list falls back to `fallback`.
 */
export const flatSort = (
  sort: ListSort | undefined,
  fallback: LineSort[]
): LineSort[] => {
  if (!sort) return fallback;
  const { key, desc } = sort;
  return isGroupTotalKey(key) ? fallback : [{ key, desc }];
};

/** The grouped list's sorts: one for the groups, one for the lines in each. */
export const groupedSort = (
  sort: ListSort | undefined
): { sort: GroupSort[]; lineSort: LineSort[] } => {
  if (!sort) return { sort: DEFAULT_GROUP_SORT, lineSort: DEFAULT_LINE_SORT };
  const { key, desc } = sort;
  if (isGroupTotalKey(key))
    return { sort: [{ key, desc }], lineSort: DEFAULT_LINE_SORT };
  switch (key) {
    case 'itemName':
    case 'itemCode':
      return { sort: [{ key, desc }], lineSort: DEFAULT_LINE_SORT };
    // Pack quantity is a column a group totals AND a line has, so it sorts
    // both: the biggest item first, and its biggest batch first.
    case 'numberOfPacks':
      return { sort: [{ key, desc }], lineSort: [{ key, desc }] };
    default:
      return { sort: DEFAULT_GROUP_SORT, lineSort: [{ key, desc }] };
  }
};
