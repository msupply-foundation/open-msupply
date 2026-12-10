import { createMemo, createResource } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { SimpleCorrectionBatches } from './correctStock.generated';

/**
 * Every batch of a medicine in the store, empty ones too, or null when they
 * couldn't be read. Background: an unread stock is the caller's to say, and
 * the app's error dialog would offer a reload that loses the visit.
 */
export const readCorrectionBatches = async (
  storeId: string,
  itemId: string
) => {
  const result = await graphqlFetch(
    SimpleCorrectionBatches,
    { storeId, itemId },
    { background: true }
  );
  if (result.kind !== 'success') return null;
  const lines = result.data.stockLines;
  return lines.__typename === 'StockLineConnector' ? lines.nodes : null;
};

type Key = readonly [storeId: string, itemId: string] | false;

/**
 * A medicine's batches, read each time `wanted` turns on, without
 * suspending: it shows on an open screen. Undefined while being read. The
 * key is compared by value, so a recompute that gives the same store and
 * medicine (a keystroke in a line's amount, a refresh of the cards) doesn't
 * read them again.
 */
export const createCorrectionBatches = (props: {
  storeId: string;
  itemId: string;
  wanted: boolean;
}) => {
  const key = createMemo<Key>(
    () => (props.wanted ? [props.storeId, props.itemId] : false),
    false,
    {
      equals: (a, b) =>
        a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1]),
    }
  );
  const [batches] = createResource(key, ([storeId, itemId]) =>
    readCorrectionBatches(storeId, itemId)
  );
  // Not the earlier read while reading again: the stock may have changed.
  const read = createMemo(() => (batches.loading ? undefined : gated(batches)));
  return read;
};
