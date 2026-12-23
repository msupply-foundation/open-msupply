import { storePath } from '@/nav/storeRelativePath';
import { stripEmpty } from '@/typeHelpers';
import { DEFAULT_PAGE_SIZE } from '@/list/pageSize';
import { CCE_CLASS_ID } from '../equipment';
import type { AssetsListVariables } from '../equipment.generated';

// The equipment list's URL-backed state and its mapping onto the GraphQL
// variables — extracted from the view so the class pinning, the destination's
// store restriction, sort and pagination (OMS-REG-CCE-04.15, OMS-REG-CCE-04.16, OMS-REG-CCE-04.19, OMS-REG-CCE-04.20) are
// testable in node vitest. Filter and sort are exactly the generated GraphQL
// shapes (kdd/type-safety: no remapping).

export type AssetFilter = NonNullable<AssetsListVariables['filter']>;

/**
 * The sort keys the list offers. The generated union carries seven, but only
 * three columns are sortable on screen (OMS-REG-CCE-04.20) — the rest have no header
 * affordance. Exported so the view's columns and the test read one list.
 */
export type AssetSortKey = NonNullable<
  AssetsListVariables['sort']
>[number]['key'];

export const SORTABLE_KEYS: readonly AssetSortKey[] = [
  'assetNumber',
  'serialNumber',
  'installationDate',
] as const;

/**
 * The filter keys a user can set from the toolbar. `classId` is deliberately
 * NOT one of them — it is the register's own pinning, merged in at query time
 * so no chip can remove it (rules › what this register holds).
 *
 * `storeId` is not one either: it is the destination's restriction, decided by
 * which of the two screens is mounted, not by the user (rules › the two
 * destinations).
 */
export type AssetUserFilter = Omit<AssetFilter, 'classId' | 'storeId' | 'id'>;

/**
 * Which destination is mounted. The same screens serve both, and this is the
 * ONLY difference between them (rules › the two destinations):
 *
 * - `store` — **Cold chain › Equipment**: pinned to the active store.
 * - `all-stores` — **Configure › Equipment**, on a central server: no store
 *   restriction at all.
 *
 * A central server reads every store's equipment, so there the pinning is the
 * frontend's to send; any other server limits the read itself (contract › the
 * store boundary).
 */
export type Destination = 'store' | 'all-stores';

/**
 * An asset's own address, under the destination it is opened from — so a link
 * from Configure › Equipment stays in Configure (OMS-REG-CCE-04.44), and one
 * from Cold chain › Equipment in Cold chain. Absolute: a link can't resolve a
 * relative path.
 */
export const assetPath = (
  storeId: string,
  destination: Destination,
  assetId: string
): string => {
  const section = destination === 'all-stores' ? 'configure' : 'cold-chain';
  return storePath(storeId, `${section}/equipment/${assetId}`);
};

export type EquipmentListState = {
  filter: AssetUserFilter;
  sort?: AssetsListVariables['sort'];
  offset: number;
  first: number;
};

/**
 * Default: installation date ascending (OMS-REG-CCE-04.19) — the reference screen's own
 * default, which it sends explicitly. Absent a sort the server orders by id, a
 * UUID, so the default is never left to the server.
 *
 * The four filters the surface shows "always" are seeded PRESENT as `null` —
 * an added-but-empty chip, which `stripEmpty` keeps out of the query — so they
 * are on the bar from arrival with no menu step (ui-surface S1 § filters). The
 * other five are added from the filter menu.
 */
export const DEFAULT_STATE: EquipmentListState = {
  filter: {
    functionalStatus: null,
    categoryId: null,
    assetNumber: null,
    serialNumber: null,
  },
  sort: [{ key: 'installationDate', desc: false }],
  offset: 0,
  first: DEFAULT_PAGE_SIZE,
};

/**
 * The interactive half of OMS-REG-CCE-04.23: a type belongs to exactly one category, so
 * changing the CATEGORY always invalidates a chosen type.
 *
 * Decided from the two filters alone, with NO reference to the type list. The
 * loaded list describes the category being LEFT — it is keyed on the filter
 * that is only now changing — so asking it whether the new category contains
 * the chosen type always answers yes, and the contradiction survives.
 * {@link clearTypeOutsideCategory} covers the other half.
 */
export const clearTypeOnCategoryChange = (
  previous: AssetUserFilter,
  next: AssetUserFilter
): AssetUserFilter => {
  if (!next.typeId?.equalTo) return next;
  if (previous.categoryId?.equalTo === next.categoryId?.equalTo) return next;
  return { ...next, typeId: null };
};

/**
 * The arriving half of OMS-REG-CCE-04.23: a URL that already carries a type from another
 * category never passes through {@link clearTypeOnCategoryChange}, so the
 * contradiction is caught once the category's own type list lands.
 *
 * An empty list while the catalogue is still loading MUST NOT clear the choice,
 * or a page load would silently drop a filter the URL carries.
 */
export const clearTypeOutsideCategory = (
  filter: AssetUserFilter,
  types: readonly { id: string }[]
): AssetUserFilter => {
  const typeId = filter.typeId?.equalTo;
  if (!typeId || types.length === 0) return filter;
  if (types.some(type => type.id === typeId)) return filter;
  return { ...filter, typeId: null };
};

/**
 * URL state + the destination → the query variables.
 *
 * - `classId` is merged in unconditionally: this register only ever lists
 *   cold-chain-equipment assets (OMS-REG-CCE-04.15).
 * - `filter.storeId` is what makes Cold chain › Equipment the active store's
 *   register (OMS-REG-CCE-04.16). The Configure destination sends none, so it
 *   lists every store's equipment (OMS-REG-CCE-04.17).
 * - `stripEmpty` drops added-but-empty filter chips so the query carries only
 *   live filters.
 * - `sort` is a single-element list: the server evaluates exactly one entry,
 *   and it is the LAST one, not the first its schema promises (contract ⚠️
 *   wire trap) — at one element the distinction cannot bite.
 */
export const buildListVariables = (
  state: EquipmentListState,
  storeId: string,
  destination: Destination
): AssetsListVariables => ({
  storeId,
  filter: buildListFilter(state, storeId, destination),
  sort: state.sort,
  page: { first: state.first, offset: state.offset },
});

/**
 * What this register reads — the user's own filters, the class pinning that
 * makes it the cold chain register, and the destination's store restriction.
 *
 * The LIST and the EXPORT read the same thing. A file is what the screen shows,
 * so **Cold chain › Equipment** exports the active store's equipment and
 * **Configure › Equipment** exports every store's, exactly as each lists it
 * (rules › export). One function, so the two cannot drift: a chip the screen
 * applies is a chip the file honours, and a row the screen may not show is a
 * row the file may not carry.
 *
 * That last point is a permission one, not a tidiness one. Configure ›
 * Equipment is gated on the asset read permission; a register-wide export from
 * the ungated screen handed a user rows they are not allowed to open.
 */
export const buildListFilter = (
  state: EquipmentListState,
  storeId: string,
  destination: Destination
): AssetFilter => ({
  ...stripEmpty(state.filter),
  classId: { equalTo: CCE_CLASS_ID },
  ...(destination === 'store' ? { storeId: { equalTo: storeId } } : {}),
});
