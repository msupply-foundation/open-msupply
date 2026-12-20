import { describe, expect, it, vi } from 'vitest';

// pageSize reads the signed-in user's remembered page size; the list's
// variables do not need it.
vi.mock('@/list/pageSize', () => ({ DEFAULT_PAGE_SIZE: 50 }));

import {
  buildVariables,
  DEFAULT_STATE,
  isActiveFor,
  statusChoice,
  storesSummary,
  userPath,
  usersListPath,
  type UserRow,
} from './usersList';

const store = (name: string, isDefault = false): UserRow['stores'][number] => ({
  storeId: name.toLowerCase(),
  code: name.slice(0, 3).toUpperCase(),
  name,
  isDefault,
});

describe('the list query', () => {
  it('starts by username, first page, filtering nothing', () => {
    expect(buildVariables('store-1', DEFAULT_STATE)).toEqual({
      storeId: 'store-1',
      page: { first: 50, offset: 0 },
      filter: null,
      sort: { key: 'username', desc: false },
    });
  });

  it('sends the search trimmed, and a blank one not at all', () => {
    expect(
      buildVariables('s', {
        ...DEFAULT_STATE,
        filter: { search: '  mere ' },
      }).filter
    ).toEqual({ search: 'mere' });
    expect(
      buildVariables('s', { ...DEFAULT_STATE, filter: { search: '   ' } })
        .filter
    ).toBeNull();
  });

  it('sends the status and store filters, and leaves out empty chips', () => {
    expect(
      buildVariables('s', {
        ...DEFAULT_STATE,
        filter: { search: null, isActive: false, storeId: 'clinic' },
      }).filter
    ).toEqual({ isActive: false, storeId: 'clinic' });
    expect(
      buildVariables('s', {
        ...DEFAULT_STATE,
        filter: { isActive: null, storeId: null },
      }).filter
    ).toBeNull();
  });

  it('pages and sorts as the state says', () => {
    expect(
      buildVariables('s', {
        ...DEFAULT_STATE,
        sort: { key: 'name', desc: true },
        offset: 40,
        first: 20,
      })
    ).toMatchObject({
      page: { first: 20, offset: 40 },
      sort: { key: 'name', desc: true },
    });
  });
});

describe('the status filter', () => {
  it('maps the choice to the filter and back', () => {
    expect(isActiveFor('active')).toBe(true);
    expect(isActiveFor('inactive')).toBe(false);
    expect(isActiveFor('')).toBeNull();
    expect(statusChoice(true)).toBe('active');
    expect(statusChoice(false)).toBe('inactive');
    expect(statusChoice(null)).toBe('');
  });
});

describe('the Stores column', () => {
  it('names the default first, then the rest by name, counting the others', () => {
    expect(
      storesSummary([
        store('Zeta'),
        store('Clinic'),
        store('Central', true),
        store('Alpha'),
      ])
    ).toEqual({ names: ['Central', 'Alpha'], more: 2 });
  });

  it('names them all when there are few', () => {
    expect(storesSummary([store('Clinic')])).toEqual({
      names: ['Clinic'],
      more: 0,
    });
    expect(storesSummary([])).toEqual({ names: [], more: 0 });
  });
});

describe('addresses', () => {
  it('puts a user’s page under the list', () => {
    expect(usersListPath('store-1')).toBe('/store-1/configure/users');
    expect(userPath('store-1', 'a/b')).toBe('/store-1/configure/users/a%2Fb');
  });
});
