import { graphqlFetch } from '../../api/graphql';
import { ItemVariants, type ItemVariantsResult } from './itemVariant.generated';

// One of an item's variants, as the Item variant field lists it.
export type ItemVariant = Extract<
  ItemVariantsResult['items'],
  { __typename: 'ItemConnector' }
>['nodes'][number]['variants'][number];

// Fetch an item's variants for the Item variant field. [] on a failed fetch,
// which just leaves the field hidden (graphqlFetch already surfaced the error).
// A plain fetch, not a resource: the editors call it as they load an item into
// an already-open dialog, which must never suspend.
export const fetchItemVariants = async (
  storeId: string,
  itemId: string
): Promise<ItemVariant[]> => {
  const result = await graphqlFetch(ItemVariants, { storeId, itemId });
  return result.kind === 'success' &&
    result.data.items.__typename === 'ItemConnector'
    ? (result.data.items.nodes[0]?.variants ?? [])
    : [];
};
