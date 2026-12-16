import type { TenderLine } from './itemsList';
import type {
  ImportTenderLinesVariables,
  TenderMasterListItemsResult,
} from './tenderItems.generated';

/** An item on a master list, as the window reads it. */
export type MasterListItem =
  TenderMasterListItemsResult['masterListLines']['nodes'][number]['item'];

/** What adding a master list would do to the tender. */
export type MasterListSplit = {
  /** The items to add as lines, in the list's order. */
  adding: MasterListItem[];
  /** The items already on the tender, which aren't added again. */
  skipping: MasterListItem[];
};

/**
 * Splits a master list's items into those to add and those already on the
 * tender (spec/procurement/items rules § adding items). Only stock items are
 * offered, as the line window's item search offers them, and an item on the
 * list twice is added once.
 */
export const splitMasterList = (
  items: readonly MasterListItem[],
  lines: readonly Pick<TenderLine, 'itemId'>[]
): MasterListSplit => {
  const onTender = new Set(lines.map(line => line.itemId));
  const seen = new Set<string>();
  const split: MasterListSplit = { adding: [], skipping: [] };
  for (const item of items) {
    if (item.type !== 'STOCK' || seen.has(item.id)) continue;
    seen.add(item.id);
    (onTender.has(item.id) ? split.skipping : split.adding).push(item);
  }
  return split;
};

/**
 * The import that adds a master list's items: one line per item, without a
 * quantity, its id given so a retry after a lost reply is the same import.
 * The tender's log names the list under its own key (`masterListName`); the
 * import still takes a file name, so the list's name fills that too.
 */
export const masterListInput = (
  tenderId: string,
  listName: string,
  adding: readonly { id: string; itemId: string }[]
): ImportTenderLinesVariables['input'] => ({
  tenderId,
  fileName: listName,
  masterListName: listName,
  lines: adding.map(line => ({ id: line.id, itemId: line.itemId })),
});
