import { graphqlFetch } from '../../api/graphql';
import { MasterLists, type MasterListsResult } from './masterList.generated';
import { createStoreScopedResource } from '../../api/storeScopedResource';
import { currentStoreId } from '../../store/storeContext';

// One master-list node (id + name) — what a picker needs.
export type MasterList = MasterListsResult['masterLists']['nodes'][number];

// Current-store master-lists cache: fetched once per store (filtered to lists
// joined to that store — storeId alone doesn't scope, see contract), shared/
// deduped, refetched on store change (createStoreScopedResource). Module-scope
// singleton so the dedup is real — every consumer reads this one instance.
// Read via `.noSuspense()` at the call site so a pending first load never
// trips a <Suspense> boundary (kdd/state-management: no remounts).
export const masterListsResource = createStoreScopedResource<MasterList>(
  currentStoreId,
  async (storeId, { background }) => {
    const result = await graphqlFetch(
      MasterLists,
      { storeId, filter: { existsForStoreId: { equalTo: storeId } } },
      { background }
    );
    return result.kind === 'success'
      ? result.data.masterLists.nodes
      : undefined;
  }
);
