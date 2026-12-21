import { graphqlFetch } from '../../api/graphql';
import { ItemsWithStock, type ItemsWithStockResult } from './item.generated';
import type { Page } from '../../ui/utils/createPaginatedSearch';

// One item option: the fields the search selector shows/needs. The row shows
// "code - name" and available stock (Σ available batch packs * packSize) +
// unit; id feeds the selection.
export type ItemOption = {
  id: string;
  code: string;
  name: string;
  unitName: string | null;
  /**
   * Available units in store = Σ availableBatches (availableNumberOfPacks *
   * packSize).
   */
  availableUnits: number;
  /**
   * Whether the item is a vaccine — gates the doses / VVM display downstream.
   */
  isVaccine: boolean;
  /** The item's configured doses-per-unit — the doses-display multiplier. */
  doses: number;
  /** A service item: no stock, so the row shows a Service badge instead. */
  isService: boolean;
  /** Default pack size — a new inbound line's starting pack size (OMS-REG-REPL-09.10/.11). */
  defaultPackSize: number;
  /**
   * The store's default sell price per pack (0 when no store properties) —
   * prefills a new inbound line's cost AND sell price (OMS-REG-REPL-09.10/.11).
   */
  defaultSellPricePerPack: number;
  /**
   * The item's volume per pack — a new inbound line's starting volume
   * (OMS-REG-REPL-09.43).
   */
  volumePerPack: number;
};

type ItemNode = Extract<
  ItemsWithStockResult['items'],
  { __typename: 'ItemConnector' }
>['nodes'][number];

// Σ over the item's available batches of availableNumberOfPacks * packSize —
// the AVAILABLE-stock figure shown in the option row (summed client-side; see
// item.graphql for why not a stat, and why available rather than total).
const availableUnitsOf = (node: ItemNode): number =>
  node.availableBatches.nodes.reduce(
    (sum, batch) => sum + batch.availableNumberOfPacks * batch.packSize,
    0
  );

/** What `lookUpItemById` found for an id. */
export type ItemLookup =
  | { kind: 'found'; item: ItemOption }
  /** The id resolves to no item this store can see. */
  | { kind: 'missing' }
  /** The request failed — graphqlFetch has already reported it. */
  | { kind: 'failed' };

/**
 * Resolve one item by id, telling a failed request apart from an id that
 * resolves to nothing — for a caller that must act differently on each (a
 * scan whose code is known, spec/barcode-scanning: a failed lookup opens
 * nothing). Reuses the search operation with an id filter.
 */
export const lookUpItemById = async (
  storeId: string,
  id: string,
  // Scope the answer to one master list (a program's catalogue, as the item
  // search scopes it): an item outside it answers `missing`.
  options: { masterListId?: string } = {}
): Promise<ItemLookup> => {
  const result = await graphqlFetch(ItemsWithStock, {
    storeId,
    filter: {
      id: { equalTo: id },
      ...(options.masterListId
        ? { masterListId: { equalTo: options.masterListId } }
        : {}),
    },
    page: { first: 1 },
  });
  if (result.kind !== 'success') return { kind: 'failed' };
  const node = result.data.items.nodes[0];
  if (!node) return { kind: 'missing' };
  return {
    kind: 'found',
    item: {
      id: node.id,
      code: node.code,
      name: node.name,
      unitName: node.unitName,
      availableUnits: availableUnitsOf(node),
      isVaccine: node.isVaccine,
      doses: node.doses,
      isService: node.type === 'SERVICE',
      defaultPackSize: node.defaultPackSize,
      defaultSellPricePerPack:
        node.itemStoreProperties?.defaultSellPricePerPack ?? 0,
      volumePerPack: node.volumePerPack,
    },
  };
};

/**
 * Resolve one item by id — the label restore for a picker reopened with only a
 * stored id (e.g. the report argument form re-opened from URL arguments,
 * spec/reports S3). Undefined when the id doesn't resolve or the request
 * failed (the picker just shows empty).
 */
export const fetchItemById = async (
  storeId: string,
  id: string
): Promise<ItemOption | undefined> => {
  const lookup = await lookUpItemById(storeId, id);
  return lookup.kind === 'found' ? lookup.item : undefined;
};

/**
 * Fold one already-on-document probe answer into the search's presence map
 * (the option-row marker's backing state). Every probed id gets an explicit
 * true/false — not just the hits — so re-probing an item whose lines were
 * since deleted clears its stale mark instead of leaving it stuck true.
 */
export const presencePatch = (
  probedIds: string[],
  presentIds: string[]
): Record<string, boolean> => {
  const hits = new Set(presentIds);
  return Object.fromEntries(probedIds.map(id => [id, hits.has(id)]));
};

/** What an item search offers, read on each fetch. */
export type ItemPageOptions = {
  storeId: string;
  /** Items not to offer. Omitted = none. */
  excludeItemIds?: string[];
  /**
   * Narrow to items with stock on hand (the stock-movement line editor's item
   * search — spec/stock-movements/ui-surface.md S3). Omitted = every item.
   */
  hasStockOnHand?: boolean;
  /**
   * Restrict to one master list — the program-scoped prescription picker
   * (issue #928); a program shares its master list's id. Omitted = the whole
   * visible catalogue.
   */
  masterListId?: string;
  /**
   * The server's `ignoreForOrders` flag: `false` keeps only items the store
   * may order — the purchase-order line editor's chooser (spec/purchase-orders
   * rules › choosing the item). Omitted = no filter.
   */
  ignoreForOrders?: boolean;
  /** Offer service items as well as stock (purchase order line editor). */
  includeServiceItems?: boolean;
  /**
   * Restrict to one item category, by name — a prescription written from a
   * program form offers the items of the method chosen (the form library's
   * PrescriptionInput). Omitted = every category.
   */
  categoryName?: string;
  /**
   * Also offer hidden items that have stock on hand (isVisibleOrOnHand).
   * Omitted = visible items only. The server then ignores hasStockOnHand.
   */
  includeHiddenWithStock?: boolean;
  /**
   * Also offer inactive items that have stock on hand (isActiveOrOnHand),
   * where their stock may still go out (spec/stock rules › inactive items).
   * Omitted = active items only.
   */
  includeInactiveWithStock?: boolean;
};

/**
 * Fetch one page of stock items for the search selector: server-side filtered
 * by `search` (codeOrName) and excluding `excludeItemIds`. Returns the page's
 * rows + the grand total (so the caller knows when to stop paging), or
 * undefined on a failed fetch (graphqlFetch already surfaced it).
 *
 * NOTE no line editor passes exclusions: an add-item lookup offers items the
 * document already holds, and picking one loads that item's existing entry
 * (spec/ui-standards/controls.md § async lookup). The remaining callers are
 * the item-catalogue admin modals, whose exclusions are structural rather than
 * already-added — an item cannot be its own bundled/ancillary variant.
 *
 * A curried factory that hands createPaginatedSearch a plain
 * (search, offset) => Page fetcher. `options` is an accessor (not a snapshot),
 * read on each fetch, so a later prop change is picked up without recreating
 * the search primitive.
 */
export const itemPageFetcher =
  (pageSize: number, options: () => ItemPageOptions) =>
  async (
    search: string,
    offset: number,
    signal?: AbortSignal
  ): Promise<Page<ItemOption> | undefined> => {
    const {
      storeId,
      excludeItemIds = [],
      hasStockOnHand,
      masterListId,
      ignoreForOrders,
      includeServiceItems,
      categoryName,
      includeHiddenWithStock,
      includeInactiveWithStock,
    } = options();
    const result = await graphqlFetch(
      ItemsWithStock,
      {
        storeId,
        filter: {
          type: includeServiceItems
            ? { equalAny: ['STOCK', 'SERVICE'] }
            : { equalTo: 'STOCK' },
          ...(includeHiddenWithStock
            ? { isVisibleOrOnHand: true }
            : { isVisible: true }),
          ...(includeInactiveWithStock
            ? { isActiveOrOnHand: true }
            : { isActive: true }),
          ...(hasStockOnHand !== undefined ? { hasStockOnHand } : {}),
          ...(search ? { codeOrName: { like: search } } : {}),
          ...(excludeItemIds.length
            ? { id: { notEqualAll: excludeItemIds } }
            : {}),
          ...(masterListId ? { masterListId: { equalTo: masterListId } } : {}),
          ...(ignoreForOrders !== undefined ? { ignoreForOrders } : {}),
          ...(categoryName !== undefined ? { categoryName } : {}),
        },
        // Sort by item name ascending — stable across pages so infinite scroll
        // doesn't reshuffle rows as new pages append.
        sort: [{ key: 'name', desc: false }],
        page: { first: pageSize, offset },
      },
      { signal }
    );
    if (result.kind !== 'success') return undefined;

    const { items } = result.data;
    return {
      nodes: items.nodes.map(node => ({
        id: node.id,
        code: node.code,
        name: node.name,
        unitName: node.unitName,
        availableUnits: availableUnitsOf(node),
        isVaccine: node.isVaccine,
        doses: node.doses,
        isService: node.type === 'SERVICE',
        defaultPackSize: node.defaultPackSize,
        defaultSellPricePerPack:
          node.itemStoreProperties?.defaultSellPricePerPack ?? 0,
        volumePerPack: node.volumePerPack,
      })),
      totalCount: items.totalCount,
    };
  };
