import { beforeEach, describe, expect, it, vi } from 'vitest';

// Configure › Store in the registry (#3326): Stores, then one store's pages
// (as the Settings prototype has them), where they sit and who sees them. The
// facility register (Store properties) is gone: a store's properties are on
// Store › General.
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

const STORE_PAGES = [
  'store-general',
  'store-features',
  'store-stock',
  'store-ordering',
  'store-shipments',
  'store-dispensing',
];

describe('the Store group', () => {
  it('is Stores, then one store’s pages in the prototype’s order', () => {
    expect(
      CONFIGURE_PAGES.filter(page => page.group === 'store').map(
        page => page.slug
      )
    ).toEqual(['store-records', ...STORE_PAGES]);
  });

  it('has no Store properties page', () => {
    expect(CONFIGURE_PAGES.map(page => page.slug)).not.toContain('stores');
    expect(CONFIGURE_PAGES.map(page => page.labelKey as string)).not.toContain(
      'configure.store-records.page-store-properties'
    );
  });

  it('offers everything to an editor of central data on an independent central', () => {
    state.central = true;
    state.standalone = true;
    state.permissions = new Set(['EDIT_CENTRAL_DATA']);
    expect(storeGroup()).toEqual(['store-records', ...STORE_PAGES]);
  });

  it('offers a store’s pages on any central, without Stores or Features where legacy mSupply owns them', () => {
    state.central = true;
    expect(storeGroup()).toEqual(
      STORE_PAGES.filter(slug => slug !== 'store-features')
    );

    state.permissions = new Set(['EDIT_CENTRAL_DATA']);
    expect(storeGroup()).toEqual(
      STORE_PAGES.filter(slug => slug !== 'store-features')
    );
  });

  it('is not offered on a remote site', () => {
    state.permissions = new Set(['EDIT_CENTRAL_DATA']);
    expect(storeGroup()).toEqual([]);
  });

  it('never shares the Stores label with another page in the index', () => {
    const labels = CONFIGURE_PAGES.map(page => page.labelKey);
    expect(labels.filter(label => label === 'stores')).toHaveLength(1);
  });
});
