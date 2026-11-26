import { beforeEach, describe, expect, it, vi } from 'vitest';

// The permissions the store context reports: those in the entered store, and
// those across all the user's stores. Some central writes are checked by the
// server with no store, so their gates read the second set.
const response = {
  entered: [] as string[],
  anyStore: [] as string[][],
};

vi.mock('../api/graphql', () => ({
  graphqlFetch: async () => ({
    kind: 'success',
    data: {
      storePreferences: { id: 'store-a' },
      preferences: {},
      me: {
        __typename: 'UserNode',
        userId: 'user',
        permissions: {
          nodes: [{ storeId: 'store-a', permissions: response.entered }],
        },
        permissionsInAnyStore: {
          nodes: response.anyStore.map(permissions => ({ permissions })),
        },
      },
    },
  }),
}));
vi.mock('../auth/authContext', () => ({ authUser: () => undefined }));
vi.mock('../intl', () => ({ t: (key: string) => key }));

const load = async (entered: string[], anyStore: string[][]) => {
  response.entered = entered;
  response.anyStore = anyStore;
  const context = await import('./storeContext');
  await context.refetchStoreContext('store-a');
  return context;
};

describe('permissions in the entered store and in any store', () => {
  beforeEach(() => vi.resetModules());

  it('finds a permission held only in another store, for any-store checks', async () => {
    const context = await load(
      ['STORE_ACCESS'],
      [['STORE_ACCESS'], ['EDIT_CENTRAL_DATA']]
    );
    expect(context.hasPermission('EDIT_CENTRAL_DATA')).toBe(false);
    expect(context.hasPermissionInAnyStore('EDIT_CENTRAL_DATA')).toBe(true);
    expect(context.centralDataEditReason()).toBe(
      'messages.edit-central-data-not-allowed'
    );
    expect(context.centralDataEditReason('any-store')).toBeUndefined();
  });

  it('meets a two-permission rule from two different stores', async () => {
    const context = await load(
      [],
      [['EDIT_CENTRAL_DATA'], ['NAME_PROPERTIES_MUTATE']]
    );
    const holds = context.holdsIn('any-store');
    expect(holds('EDIT_CENTRAL_DATA') && holds('NAME_PROPERTIES_MUTATE')).toBe(
      true
    );
  });

  it('gives the reason when no store holds the permission', async () => {
    const context = await load(['STORE_ACCESS'], [['STORE_ACCESS']]);
    expect(context.hasPermissionInAnyStore('EDIT_CENTRAL_DATA')).toBe(false);
    expect(context.centralDataEditReason('any-store')).toBe(
      'messages.edit-central-data-not-allowed'
    );
  });
});
