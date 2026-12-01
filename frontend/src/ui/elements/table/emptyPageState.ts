/*
 * When the table's empty page shows, and what it sits on (`emptyPage` and
 * `emptyPageSurface` on DataTable). Pure, so the rules are pinned by tests:
 * the repo has no DOM test environment, so DataTable can't be rendered in one.
 */

export interface EmptyPageInputs {
  /** The caller passed an empty page. */
  hasEmptyPage: boolean;
  /** The table is still loading its rows. */
  loading: boolean;
  /** Rows the table has to show. */
  rowCount: number;
}

/**
 * Whether the empty page shows in place of the table: only once loading has
 * settled and there are no rows.
 */
export const showsEmptyPage = (inputs: EmptyPageInputs): boolean =>
  inputs.hasEmptyPage && !inputs.loading && inputs.rowCount === 0;

/**
 * The table root's `data-empty-page-surface`: `page` only while the empty
 * page shows and the caller asked for the page body to show through it.
 * Unset otherwise, so the table keeps its white with rows, while loading,
 * and by default.
 */
export const emptyPageSurfaceAttribute = (
  showing: boolean,
  surface: 'table' | 'page' | undefined
): 'page' | undefined => (showing && surface === 'page' ? 'page' : undefined);
