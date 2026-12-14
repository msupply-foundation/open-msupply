import { beforeEach, describe, expect, it, vi } from 'vitest';

// Configure › Store › Stores in the registry: where it sits, who sees it, and
// that the index never shows two pages called "Stores".
const state = {
  central: false,
  standalone: false,
  permissions: new Set<string>(),
};

vi.mock('@/store/storeContext', () => ({
  isDispensary: () => false,
  hasProgramModule: () => false,
  hasVaccineModule: () => false,
  hasPermission: (permission: string) => state.permissions.has(permission),
}));
vi.mock('@/api/serverInfo', () => ({
  isCentralServer: () => state.central,
  isCentralStandalone: () => state.standalone,
}));
vi.mock('@/plugins/pluginPages', () => ({
  pluginRouteAccess: () => undefined,
}));

import { CONFIGURE_PAGES, offeredGroups } from '../configurePages';

beforeEach(() => {
  state.central = false;
  state.standalone = false;
  state.permissions = new Set();
});

const storeGroup = () =>
  offeredGroups()
    .find(entry => entry.group === 'store')
    ?.pages.map(page => page.slug) ?? [];

describe('the Stores page', () => {
  it('leads the Store group, then Store properties', () => {
    expect(
      CONFIGURE_PAGES.filter(page => page.group === 'store').map(
        page => page.slug
      )
    ).toEqual(['store-records', 'stores']);
  });

  it('is labelled Stores, and the facility register Store properties', () => {
    const labelOf = (slug: string) =>
      CONFIGURE_PAGES.find(page => page.slug === slug)?.labelKey;
    expect(labelOf('store-records')).toBe('stores');
    expect(labelOf('stores')).toBe(
      'configure.store-records.page-store-properties'
    );
  });

  it('is offered where central data is edited here, beside Store properties', () => {
    state.central = true;
    state.standalone = true;
    state.permissions = new Set(['EDIT_CENTRAL_DATA']);
    expect(storeGroup()).toEqual(['store-records', 'stores']);
  });

  it('is not offered without EDIT_CENTRAL_DATA, or on a central server with legacy mSupply', () => {
    state.central = true;
    state.standalone = true;
    expect(storeGroup()).toEqual(['stores']);

    state.standalone = false;
    state.permissions = new Set(['EDIT_CENTRAL_DATA']);
    expect(storeGroup()).toEqual(['stores']);
  });

  it('never shares its label with another page in the index', () => {
    const labels = CONFIGURE_PAGES.map(page => page.labelKey);
    expect(labels.filter(label => label === 'stores')).toHaveLength(1);
  });
});
