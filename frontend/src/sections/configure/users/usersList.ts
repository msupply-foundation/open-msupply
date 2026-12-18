import { stripEmpty } from '@/typeHelpers';
import { DEFAULT_PAGE_SIZE } from '@/list/pageSize';
import { storePath } from '@/nav/storeRelativePath';
import type {
  CentralUserRowFragment,
  CentralUsersVariables,
} from './users.generated';

/*
 * Configure › Access › Users — the list's logic, pure so it is pinned by
 * tests (usersList.test.ts). The list pages, searches, filters and sorts on
 * the server (a site can have hundreds of users): this builds the query's
 * variables from the URL-backed list state.
 */

export type UserRow = CentralUserRowFragment;
export type UsersFilter = NonNullable<CentralUsersVariables['filter']>;
export type UsersSort = NonNullable<CentralUsersVariables['sort']>;
export type UsersSortKey = UsersSort['key'];

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

export interface UsersListState {
  /** `null` marks a filter chip added but not yet set. */
  filter: UsersFilter;
  sort: UsersSort;
  offset: number;
  first: number;
}

/** By username, the search chip showing from the start. */
export const DEFAULT_STATE: UsersListState = {
  filter: { search: null },
  sort: { key: 'username', desc: false },
  offset: 0,
  first: DEFAULT_PAGE_SIZE,
};

/** The query's variables. An empty chip, or a blank search, filters nothing. */
export const buildVariables = (
  storeId: string,
  state: UsersListState
): CentralUsersVariables => {
  const search = state.filter.search?.trim();
  const filter = stripEmpty({ ...state.filter, search: search || null });
  return {
    storeId,
    page: { first: state.first, offset: state.offset },
    filter: Object.keys(filter).length > 0 ? filter : null,
    sort: state.sort,
  };
};

/** The status filter's choice, as the select shows it. */
export type StatusChoice = '' | 'active' | 'inactive';

export const statusChoice = (
  isActive: boolean | null | undefined
): StatusChoice => (isActive == null ? '' : isActive ? 'active' : 'inactive');

export const isActiveFor = (choice: StatusChoice): boolean | null =>
  choice === '' ? null : choice === 'active';

/** The Stores column: the default store first, then by name; the first few
 *  named, how many more counted. */
export const storesSummary = (
  stores: UserRow['stores'],
  shown = 2
): { names: string[]; more: number } => {
  const sorted = [...stores].sort(
    (a, b) =>
      Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name)
  );
  return {
    names: sorted.slice(0, shown).map(store => store.name),
    more: Math.max(0, sorted.length - shown),
  };
};

/** Where a user's page is, router-space. */
export const userPath = (storeId: string, userId: string): string =>
  storePath(storeId, `configure/users/${encodeURIComponent(userId)}`);

export const usersListPath = (storeId: string): string =>
  storePath(storeId, 'configure/users');
