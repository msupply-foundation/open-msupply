import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createComputed, createRoot } from 'solid-js';

// The definitions cache under the post-sync refresh: a run that completes
// refetches every scope a screen has read, so definitions the sync delivered
// show without a reload (OMS-REG-SYNC-03.31), and an unchanged refetch wakes
// no reader (OMS-REG-SYNC-03.32). The server is mocked at graphqlFetch; each
// test imports a fresh module, since the cache is module state.

const server = vi.hoisted(() => ({
  ids: [] as string[],
  reads: [] as string[],
  background: [] as boolean[],
  fail: false,
}));

vi.mock('../../api/graphql', () => ({
  graphqlFetch: vi.fn(
    async (
      _doc: unknown,
      vars: { scope: string },
      options?: { background?: boolean }
    ) => {
      server.reads.push(vars.scope);
      server.background.push(options?.background ?? false);
      if (server.fail) return { kind: 'unexpectedError' };
      return {
        kind: 'success',
        // A fresh object every response, as a real parse would give.
        data: { customFields: { nodes: server.ids.map(id => ({ id })) } },
      };
    }
  ),
}));

const settle = () => new Promise<void>(r => setTimeout(r));

beforeEach(() => {
  vi.resetModules();
  server.ids = ['field-a'];
  server.reads = [];
  server.background = [];
  server.fail = false;
});

describe('invalidateCustomFieldDefinitions', () => {
  it('refetches a scope that has been read and publishes the new definitions', async () => {
    const { customFieldDefinitions, invalidateCustomFieldDefinitions } =
      await import('./customFieldsResource');
    const reader = customFieldDefinitions('NAME');
    const dispose = createRoot(d => {
      createComputed(() => reader.noSuspense());
      return d;
    });
    await settle();
    expect(reader.noSuspense().map(f => f.id)).toEqual(['field-a']);

    server.ids = ['field-a', 'field-b'];
    invalidateCustomFieldDefinitions();
    await settle();
    expect(reader.noSuspense().map(f => f.id)).toEqual(['field-a', 'field-b']);

    dispose();
  });

  it('an unchanged refetch notifies no reader and keeps the original list', async () => {
    const { customFieldDefinitions, invalidateCustomFieldDefinitions } =
      await import('./customFieldsResource');
    const reader = customFieldDefinitions('NAME');
    let runs = 0;
    const dispose = createRoot(d => {
      createComputed(() => {
        reader.noSuspense();
        runs++;
      });
      return d;
    });
    await settle();
    const original = reader.noSuspense();
    const runsAfterLoad = runs;

    invalidateCustomFieldDefinitions();
    await settle();
    expect(server.reads).toHaveLength(2);
    expect(runs).toBe(runsAfterLoad);
    expect(reader.noSuspense()).toBe(original);

    dispose();
  });

  it('reads as loading only for the first fetch, not while a read scope refetches', async () => {
    const { customFieldDefinitions, invalidateCustomFieldDefinitions } =
      await import('./customFieldsResource');
    const reader = customFieldDefinitions('NAME');
    const seen: boolean[] = [];
    const dispose = createRoot(d => {
      createComputed(() => seen.push(reader.loading()));
      return d;
    });
    await settle();
    expect(seen).toEqual([true, false]);

    invalidateCustomFieldDefinitions();
    expect(reader.loading()).toBe(false);
    await settle();
    expect(seen).toEqual([true, false]);

    dispose();
  });

  it('refetches in the background, so a failure opens no global modal; the first load does not', async () => {
    const { customFieldDefinitions, invalidateCustomFieldDefinitions } =
      await import('./customFieldsResource');
    const reader = customFieldDefinitions('NAME');
    const dispose = createRoot(d => {
      createComputed(() => reader.noSuspense());
      return d;
    });
    await settle();
    invalidateCustomFieldDefinitions();
    await settle();

    expect(server.background).toEqual([false, true]);

    dispose();
  });

  it('a failed refetch keeps the definitions already held; a failed first load is empty', async () => {
    const { customFieldDefinitions, invalidateCustomFieldDefinitions } =
      await import('./customFieldsResource');
    const held = customFieldDefinitions('NAME');
    const dispose = createRoot(d => {
      createComputed(() => held.noSuspense());
      return d;
    });
    await settle();
    const before = held.noSuspense();

    server.fail = true;
    invalidateCustomFieldDefinitions();
    await settle();
    expect(held.noSuspense()).toBe(before);
    expect(held.noSuspense().map(f => f.id)).toEqual(['field-a']);

    const fresh = customFieldDefinitions('PATIENT');
    const disposeFresh = createRoot(d => {
      createComputed(() => fresh.noSuspense());
      return d;
    });
    await settle();
    expect(fresh.noSuspense()).toEqual([]);

    dispose();
    disposeFresh();
  });

  it('fetches nothing for a scope never read', async () => {
    const { invalidateCustomFieldDefinitions } =
      await import('./customFieldsResource');
    invalidateCustomFieldDefinitions();
    await settle();
    expect(server.reads).toHaveLength(0);
  });
});
