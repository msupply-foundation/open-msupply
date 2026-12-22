/*
 * The store a Configure › Store page is on (#3326), in its address: `?store=`
 * names a store other than the one you are signed in to. Its own small file,
 * as the Configure index and router read it and must not load the pages.
 */

/** The `?store=` query of a Store page: none for the store you are signed in
 *  to, so its address stays the plain page. */
export const storeQuery = (
  forStoreId: string | undefined,
  signedInStoreId: string
): string =>
  forStoreId && forStoreId !== signedInStoreId
    ? `?store=${encodeURIComponent(forStoreId)}`
    : '';

/** A store's General page, store-relative: what opening a store in Stores
 *  (or its name record) leads to. */
export const storeGeneralPath = (
  forStoreId: string,
  signedInStoreId: string
): string =>
  `configure/store-general${storeQuery(forStoreId, signedInStoreId)}`;
