import { describe, expect, it, vi } from 'vitest';

const graphqlFetch = vi.fn();
vi.mock('../../api/graphql', () => ({
  graphqlFetch: (...args: unknown[]) => graphqlFetch(...args),
}));

import { fetchStoresByIds, storeSearchFilter } from './storeResource';

// The shared Store lookup's server filter. One module, two consumers, so the
// behaviours of both are asserted here:
//
//   spec/sync-message/cases/OMS-REG-MNG-05
//     .10 — the destination picker offers every store on the server by code
//           and name, searchable on either, and does not exclude the active
//           store
//     .14 — a message can be addressed to the active store itself (which
//           depends on .10's "excludes nothing")
//
//   spec/sites — the site editor withholds only the stores already in its
//     draft, so a store belonging to ANOTHER site stays offerable and picking
//     one MOVES it.

describe('OMS-REG-MNG-05.10 — searching', () => {
  it('searches on code OR name, in one operator', () => {
    expect(storeSearchFilter('tam')).toEqual({ codeOrName: { like: 'tam' } });
  });

  it('sends NO filter for an empty search — never an empty `like`, which the server would treat as a real substring', () => {
    expect(storeSearchFilter('')).toEqual({});
  });
});

describe('OMS-REG-MNG-05.10/.14 — excluding nothing', () => {
  it('carries no id clause when the caller names no exclusions', () => {
    expect(storeSearchFilter('tam')).not.toHaveProperty('id');
  });

  it('carries no id clause for an EMPTY exclusion list, rather than an empty notEqualAll the server would have to interpret', () => {
    expect(storeSearchFilter('tam', [])).not.toHaveProperty('id');
  });
});

describe('the site editor — withholding named stores', () => {
  it('excludes exactly the ids it is given', () => {
    expect(storeSearchFilter('tam', ['a', 'b'])).toEqual({
      codeOrName: { like: 'tam' },
      id: { notEqualAll: ['a', 'b'] },
    });
  });

  it('excludes on an empty search too — the exclusion is independent of the search', () => {
    expect(storeSearchFilter('', ['a'])).toEqual({
      id: { notEqualAll: ['a'] },
    });
  });
});

// spec/reports OMS-REG-RPT-10.50 — the report form's store list, reopened from
// the URL, shows its saved stores again.
describe('OMS-REG-RPT-10.50 — the stores with given ids', () => {
  it('asks for exactly those ids, all in one page', async () => {
    const node = { id: 'a', code: 'A', storeName: 'Store A', siteId: 1 };
    graphqlFetch.mockResolvedValueOnce({
      kind: 'success',
      data: { stores: { totalCount: 1, nodes: [node] } },
    });
    expect(await fetchStoresByIds(['a', 'gone'])).toEqual([node]);
    expect(graphqlFetch.mock.lastCall?.[1]).toEqual({
      filter: { id: { equalAny: ['a', 'gone'] } },
      page: { first: 2, offset: 0 },
    });
  });

  it('asks nothing for no ids', async () => {
    graphqlFetch.mockClear();
    expect(await fetchStoresByIds([])).toEqual([]);
    expect(graphqlFetch).not.toHaveBeenCalled();
  });

  it('gives no stores when the request fails', async () => {
    graphqlFetch.mockResolvedValueOnce({ kind: 'error' });
    expect(await fetchStoresByIds(['a'])).toEqual([]);
  });
});
