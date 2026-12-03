import { beforeEach, describe, expect, it, vi } from 'vitest';

const filters: unknown[] = [];

vi.mock('@/api/graphql', async () => ({
  ...(await vi.importActual<typeof import('@/api/graphql')>('@/api/graphql')),
  graphqlFetch: (_doc: unknown, variables: { filter: unknown }) => {
    filters.push(variables.filter);
    return Promise.resolve({
      kind: 'success',
      data: { items: { nodes: [], totalCount: 0 } },
    });
  },
}));

const { itemPageFetcher } = await import('./itemResource');

const fetchFilter = async (options: {
  hiddenWithStock?: boolean;
  inactiveWithStock?: boolean;
}) => {
  const fetchPage = itemPageFetcher(
    'store',
    () => [],
    20,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    () => options.hiddenWithStock,
    () => options.inactiveWithStock
  );
  await fetchPage('', 0);
  return filters.at(-1);
};

beforeEach(() => {
  filters.length = 0;
});

// OMS-REG-DIST-03.50, OMS-REG-SMV-07.12, OMS-REG-INV-03.105, OMS-REG-DIS-12.429
describe('an item search where an inactive item’s stock may still go out', () => {
  it('offers an inactive item with stock on hand as it does a non-visible one', async () => {
    const filter = await fetchFilter({
      hiddenWithStock: true,
      inactiveWithStock: true,
    });
    expect(filter).toMatchObject({
      isVisibleOrOnHand: true,
      isActiveOrOnHand: true,
    });
    expect(filter).not.toHaveProperty('isActive');
    expect(filter).not.toHaveProperty('isVisible');
  });
});

describe('an item search that offers hidden items with stock, but not inactive ones', () => {
  // The common medicines editor: its save refuses an inactive item.
  it('still offers only active items', async () => {
    const filter = await fetchFilter({ hiddenWithStock: true });
    expect(filter).toMatchObject({ isVisibleOrOnHand: true, isActive: true });
    expect(filter).not.toHaveProperty('isActiveOrOnHand');
  });
});

describe('any other item search', () => {
  it('offers only visible, active items', async () => {
    const filter = await fetchFilter({});
    expect(filter).toMatchObject({ isVisible: true, isActive: true });
    expect(filter).not.toHaveProperty('isActiveOrOnHand');
    expect(filter).not.toHaveProperty('isVisibleOrOnHand');
  });
});
