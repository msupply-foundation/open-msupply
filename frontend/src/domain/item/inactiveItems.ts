import { graphqlFetch } from '@/api/graphql';
import { InactiveItems } from './item.generated';

/**
 * Which of `itemIds` are no longer active, by id and name; undefined when the
 * read failed (graphqlFetch has already shown the error).
 */
export const inactiveItems = async (
  storeId: string,
  itemIds: string[]
): Promise<{ id: string; name: string }[] | undefined> => {
  if (itemIds.length === 0) return [];
  const result = await graphqlFetch(InactiveItems, { storeId, itemIds });
  return result.kind === 'success' ? result.data.items.nodes : undefined;
};
