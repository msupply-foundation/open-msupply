import { beforeEach, describe, expect, it, vi } from 'vitest';

// The destination's two gates — central server, vaccine module — are
// navigation's (spec/navigation § central administration destinations), read
// off the registry by the menu, the palette and the router alike. This asserts
// the registry row the demographics spec relies on, and that no PERMISSION
// gates the destination: reading needs none (rules § access), the write
// permission is mirrored on the screen's actions (disabled with the reason),
// not the route.
//
// Behaviour anchors: none of OMS-REG-MNG-03's own — the gates are navigation's
// (OMS-REG-NAV-01); the former access criterion was not folded because a
// capability gate redirects here (spec/demographics/rules.md § Access).

const state = {
  central: false,
  vaccineModule: false,
  permissions: new Set<string>(),
};

vi.mock('@/store/storeContext', () => ({
  isDispensary: () => false,
  hasProgramModule: () => false,
  hasVaccineModule: () => state.vaccineModule,
  hasPermission: (permission: string) => state.permissions.has(permission),
}));
vi.mock('@/api/serverInfo', () => ({
  isCentralServer: () => state.central,
  isCentralStandalone: () => false,
}));

const { navConfig } = await import('@/nav/navConfig');
const { gateNav, routeAccess: navRouteAccess } = await import('@/nav/navGates');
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

const PATH = 'configure/indicators-demographics';

beforeEach(() => {
  state.central = false;
  state.vaccineModule = false;
  state.permissions = new Set();
});

describe('the registry row (navigation § central administration destinations)', () => {
  it('is a Configure › Master data page, gated on a central with legacy mSupply and the vaccine module, with no permission (left out of Independent open mSupply)', () => {
    const entry = configureEntry(PATH);
    expect(entry?.group).toBe('master-data');
    expect(entry?.labelKey).toBe('indicators-demographics');
    expect(entry?.gates).toEqual(['legacyCentral', 'vaccineModule']);
    expect(entry?.permission).toBeUndefined();
  });
});

describe('where the destination is offered', () => {
  it('is withheld on a remote site, vaccine module or not', () => {
    expect(offeredPaths()).not.toContain(PATH);
    state.vaccineModule = true;
    expect(offeredPaths()).not.toContain(PATH);
  });

  it('is withheld on a central server whose store has the vaccine module off', () => {
    state.central = true;
    expect(offeredPaths()).not.toContain(PATH);
  });

  it('is offered to EVERY user on a central server with the vaccine module on — reading needs no permission', () => {
    state.central = true;
    state.vaccineModule = true;
    expect(offeredPaths()).toContain(PATH);
    state.permissions = new Set(['EDIT_CENTRAL_DATA']);
    expect(offeredPaths()).toContain(PATH);
  });
});

describe('the URL follows the same gates (D70: a capability gate redirects)', () => {
  it('blocks the route where either gate fails', () => {
    expect(routeAccess(PATH)).toEqual({ kind: 'blocked' });
    state.central = true;
    expect(routeAccess(PATH)).toEqual({ kind: 'blocked' });
    state.central = false;
    state.vaccineModule = true;
    expect(routeAccess(PATH)).toEqual({ kind: 'blocked' });
  });

  it('admits any user where both pass, the write permission or not', () => {
    state.central = true;
    state.vaccineModule = true;
    expect(routeAccess(PATH)).toEqual({ kind: 'ok' });
    state.permissions = new Set(['EDIT_CENTRAL_DATA']);
    expect(routeAccess(PATH)).toEqual({ kind: 'ok' });
  });
});
