import { beforeEach, describe, expect, it, vi } from 'vitest';

// The screen's availability gates (spec/cold-chain-equipment rules §
// permissions, ui-surface § cross-cutting). Both are the destination's, not
// this vertical's: the store's vaccine module hides it as a capability, and
// ASSET_QUERY refuses it as a permission. The gates read runtime signals
// (store context + server info); this drives those directly, as
// navGates.test.ts does.
//
// The client half only. The gate itself is navigation's, so it carries no
// OMS-REG-CCE-04/05/06/07 behaviour of its own. The server stays the real
// guard, and that leg is recorded as a C2 gap in BUILD_REPORT.

const state = {
  vaccineModule: false,
  central: false,
  permissions: new Set<string>(),
};

vi.mock('../../store/storeContext', () => ({
  isDispensary: () => false,
  hasProgramModule: () => false,
  hasVaccineModule: () => state.vaccineModule,
  hasPermission: (permission: string) => state.permissions.has(permission),
}));
vi.mock('../../api/serverInfo', () => ({
  isCentralServer: () => state.central,
  isCentralStandalone: () => false,
}));

const { navConfig } = await import('../../nav/navConfig');
const { gateNav, routeAccess: navRouteAccess } =
  await import('../../nav/navGates');
const { CONFIGURE_PAGES, offeredPages, pageAccess, pageForPath } =
  await import('@/sections/configure/configurePages');

// The menu's destinations plus the Configure pages (#3326), where this screen
// moved from Manage; a Configure page's URL is judged by the Configure
// registry.
const offeredPaths = () => [
  ...gateNav(navConfig).flatMap(item => [
    item.path,
    ...(item.children ?? []).map(child => child.path),
  ]),
  ...offeredPages().map(page => `configure/${page.slug}`),
];
const routeAccess = (path: string) => {
  const page = pageForPath(path);
  return page ? pageAccess(page) : navRouteAccess(path);
};
const configureEntry = (path: string) =>
  CONFIGURE_PAGES.find(page => `configure/${page.slug}` === path);

const COLD_CHAIN = 'cold-chain/equipment';
const CONFIGURE = 'configure/equipment';

beforeEach(() => {
  state.vaccineModule = false;
  state.central = false;
  state.permissions = new Set();
});

describe('the destination declares both of its gates', () => {
  it('sits in the Cold chain group, which carries the vaccine-module gate', () => {
    const section = navConfig.find(item => item.path === 'cold-chain');
    expect(section?.gate).toBe('vaccineModule');
    const entry = section?.children?.find(child => child.path === COLD_CHAIN);
    expect(entry?.labelKey).toBe('equipment');
    expect(entry?.permission).toBe('ASSET_QUERY');
  });

  it('names the second destination in Configure, behind BOTH gates', () => {
    // The two are the same screens; only the store scope differs (rules › the
    // two destinations). So the read permission is the same too.
    const entry = configureEntry(CONFIGURE);
    expect(entry?.gates).toEqual(['central', 'vaccineModule']);
    expect(entry?.permission).toBe('ASSET_QUERY');
  });
});

describe('the screen is withheld without the asset read permission', () => {
  it('withholds the nav entry from a user who lacks it', () => {
    state.vaccineModule = true;
    expect(offeredPaths()).not.toContain(COLD_CHAIN);
  });

  it('refuses the URL rather than redirecting — the address stays as typed', () => {
    state.vaccineModule = true;
    expect(routeAccess(COLD_CHAIN)).toEqual({ kind: 'denied' });
  });

  it('offers it once the user holds the permission', () => {
    state.vaccineModule = true;
    state.permissions = new Set(['ASSET_QUERY']);
    expect(offeredPaths()).toContain(COLD_CHAIN);
    expect(routeAccess(COLD_CHAIN)).toEqual({ kind: 'ok' });
  });
});

describe('the vaccine module gates the whole Cold chain section', () => {
  it('withholds the destination from a store without it, permission or not', () => {
    state.permissions = new Set(['ASSET_QUERY']);
    expect(offeredPaths()).not.toContain(COLD_CHAIN);
  });
});

describe('OMS-REG-CCE-04.43 — the second destination is withheld without the permission too', () => {
  it('withholds it from a central-server user who lacks the read permission', () => {
    state.central = true;
    state.vaccineModule = true;
    expect(offeredPaths()).not.toContain(CONFIGURE);
  });

  it('refuses the URL rather than redirecting', () => {
    state.central = true;
    state.vaccineModule = true;
    expect(routeAccess(CONFIGURE)).toEqual({ kind: 'denied' });
  });
});

describe('OMS-REG-CCE-04.41 / .42 — Configure › Equipment is a central-server page', () => {
  it('is withheld on a site that is not central', () => {
    state.vaccineModule = true;
    state.permissions = new Set(['ASSET_QUERY']);
    expect(offeredPaths()).not.toContain(CONFIGURE);
  });

  it('is offered on a central server with the vaccine module', () => {
    state.central = true;
    state.vaccineModule = true;
    state.permissions = new Set(['ASSET_QUERY']);
    expect(offeredPaths()).toContain(CONFIGURE);
  });
});

describe('the register is reachable with the read permission held', () => {
  it('offers the destination and admits the URL', () => {
    state.vaccineModule = true;
    state.permissions = new Set(['ASSET_QUERY', 'ASSET_MUTATE']);
    expect(offeredPaths()).toContain(COLD_CHAIN);
    expect(routeAccess(COLD_CHAIN)).toEqual({ kind: 'ok' });
  });
});
