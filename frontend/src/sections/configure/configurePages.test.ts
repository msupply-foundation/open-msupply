import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Configure registry (#3326): who is offered which page, which groups the
// index shows, what a page's URL does, and where each old address lands. The
// gates read store context and server info; the tests drive those directly.
const state = {
  vaccineModule: false,
  central: false,
  standalone: false,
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
  isCentralStandalone: () => state.standalone,
}));
vi.mock('@/plugins/pluginPages', () => ({
  pluginRouteAccess: () => undefined,
}));

import { CONFIGURE_LEGACY_PATHS } from '@/nav/navConfig';
import { visibleSections } from '@/sections/settings/sectionVisibility';
import {
  CONFIGURE_PAGES,
  CONFIGURE_REDIRECTS,
  offeredGroups,
  offeredPages,
  pageAccess,
  pageForPath,
  type ConfigurePage,
} from './configurePages';

beforeEach(() => {
  state.vaccineModule = false;
  state.central = false;
  state.standalone = false;
  state.permissions = new Set();
});

const offered = () => offeredPages().map(page => page.slug);
const page = (slug: string): ConfigurePage => {
  const found = CONFIGURE_PAGES.find(entry => entry.slug === slug);
  if (!found) throw new Error(`no page ${slug}`);
  return found;
};

const CENTRAL_RECORD_PAGES = [
  'abbreviations',
  'currencies',
  'customers-suppliers',
  'diagnoses',
  'item-categories',
  'item-warnings',
  'items',
  'location-types',
  'master-lists',
  'reasons',
  'units',
  'vvm-statuses',
];

describe('the registry', () => {
  it('has one entry per slug', () => {
    const slugs = CONFIGURE_PAGES.map(entry => entry.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('lists the groups in index order', () => {
    state.central = true;
    state.standalone = true;
    state.vaccineModule = true;
    state.permissions = new Set(['SERVER_ADMIN', 'EDIT_CENTRAL_DATA']);
    expect(offeredGroups().map(entry => entry.group)).toEqual([
      'you-and-your-device',
      'this-server',
      'store',
      'all-stores',
      'master-data',
      'access',
    ]);
  });
});

describe('who sees which page', () => {
  it('offers a store user on a remote site only Preferences and Devices', () => {
    expect(offered()).toEqual(['preferences', 'devices']);
    expect(offeredGroups().map(entry => entry.group)).toEqual([
      'you-and-your-device',
    ]);
  });

  it('keeps the Settings sections exactly as sectionVisibility had them', () => {
    const SECTION_PAGE = {
      'display-settings': 'preferences',
      synchronisation: 'sync',
      appearance: 'appearance',
      support: 'backups-support',
      devices: 'devices',
      configuration: 'configuration',
      'health-supply-hub': 'health-supply-hub',
    } as const;
    for (const centralServer of [false, true])
      for (const serverAdmin of [false, true]) {
        state.central = centralServer;
        state.permissions = new Set(serverAdmin ? ['SERVER_ADMIN'] : []);
        const settingsPages = offered().filter(slug =>
          Object.values<string>(SECTION_PAGE).includes(slug)
        );
        expect([...settingsPages].sort()).toEqual(
          visibleSections({ centralServer, serverAdmin })
            .map(section => SECTION_PAGE[section])
            .sort()
        );
      }
  });

  it('keeps the old Manage and Programs gates for the pages that moved in', () => {
    // Any user of a central server: what Manage offered without admin.
    state.central = true;
    expect(offered()).toEqual(
      expect.arrayContaining(['store-general', 'general', 'activities'])
    );
    expect(offered()).not.toContain('sites');
    expect(offered()).not.toContain('immunisations');

    // The vaccine module adds Immunisations and Indicators (on a central with
    // legacy mSupply: see below); Equipment also needs its read permission.
    state.vaccineModule = true;
    expect(offered()).toEqual(
      expect.arrayContaining(['immunisations', 'indicators-demographics'])
    );
    expect(offered()).not.toContain('equipment');
    state.permissions = new Set(['ASSET_QUERY']);
    expect(offered()).toContain('equipment');

    // Server admin: the admin-only pages; Import and export also standalone.
    state.permissions = new Set(['SERVER_ADMIN']);
    expect(offered()).toEqual(
      expect.arrayContaining([
        'custom-fields',
        'plugins',
        'reports',
        'sync-message',
        'help-documents',
      ])
    );
    // Sites also needs the server's own permission for it: see below.
    expect(offered()).not.toContain('sites');
    expect(offered()).not.toContain('import-export');
    state.standalone = true;
    expect(offered()).toContain('import-export');
  });

  it('offers Plugins to a server admin on any central server, nowhere else (OMS-REG-MNG-07.7, .85)', () => {
    const plugins = page('plugins');
    expect(plugins.group).toBe('all-stores');
    for (const central of [false, true])
      for (const standalone of [false, true])
        for (const serverAdmin of [false, true]) {
          state.central = central;
          state.standalone = standalone;
          state.permissions = new Set(serverAdmin ? ['SERVER_ADMIN'] : []);
          const allowed = central && serverAdmin;
          const where = JSON.stringify({ central, standalone, serverAdmin });
          expect(offered().includes('plugins'), where).toBe(allowed);
          // Blocked, not denied: its address goes to the first page offered,
          // which is Preferences for everyone.
          expect(pageAccess(plugins).kind, where).toBe(
            allowed ? 'ok' : 'blocked'
          );
          expect(offered()[0], where).toBe('preferences');
        }
  });

  it('offers Sync message to a server admin on any central server, nowhere else (OMS-REG-MNG-05.1, .30, .31)', () => {
    const syncMessage = page('sync-message');
    expect(syncMessage.group).toBe('all-stores');
    for (const central of [false, true])
      for (const standalone of [false, true])
        for (const serverAdmin of [false, true]) {
          state.central = central;
          state.standalone = standalone;
          state.permissions = new Set(serverAdmin ? ['SERVER_ADMIN'] : []);
          const allowed = central && serverAdmin;
          const where = JSON.stringify({ central, standalone, serverAdmin });
          expect(offered().includes('sync-message'), where).toBe(allowed);
          // Blocked, not denied: its address goes to the first page offered,
          // which is Preferences for everyone.
          expect(pageAccess(syncMessage).kind, where).toBe(
            allowed ? 'ok' : 'blocked'
          );
          expect(offered()[0], where).toBe('preferences');
        }
  });

  it('offers Sites on any central server to a server admin who may edit central data, nowhere else (OMS-FUN-SYC-002.14, .45, .46, .48)', () => {
    const sites = page('sites');
    expect(sites.group).toBe('access');
    for (const central of [false, true])
      for (const standalone of [false, true])
        for (const serverAdmin of [false, true])
          for (const editCentralData of [false, true]) {
            state.central = central;
            state.standalone = standalone;
            state.permissions = new Set([
              ...(editCentralData ? ['EDIT_CENTRAL_DATA'] : []),
              ...(serverAdmin ? ['SERVER_ADMIN'] : []),
            ]);
            const centralAdmin = central && serverAdmin;
            const where = JSON.stringify({
              central,
              standalone,
              serverAdmin,
              editCentralData,
            });
            expect(offered().includes('sites'), where).toBe(
              centralAdmin && editCentralData
            );
            // Blocked goes to the first page offered, which is Preferences for
            // everyone; denied keeps the address and shows the no-permission
            // notice.
            expect(pageAccess(sites).kind, where).toBe(
              !centralAdmin ? 'blocked' : editCentralData ? 'ok' : 'denied'
            );
            expect(offered()[0], where).toBe('preferences');
          }
  });

  it('offers Help documents to a server admin on any central server, nowhere else (OMS-REG-HLP-01.28, .38, .39)', () => {
    const helpDocuments = page('help-documents');
    expect(helpDocuments.group).toBe('master-data');
    for (const central of [false, true])
      for (const standalone of [false, true])
        for (const serverAdmin of [false, true]) {
          state.central = central;
          state.standalone = standalone;
          state.permissions = new Set(serverAdmin ? ['SERVER_ADMIN'] : []);
          const allowed = central && serverAdmin;
          const where = JSON.stringify({ central, standalone, serverAdmin });
          expect(offered().includes('help-documents'), where).toBe(allowed);
          // Blocked, not denied: its address goes to the first page offered,
          // which is Preferences for everyone.
          expect(pageAccess(helpDocuments).kind, where).toBe(
            allowed ? 'ok' : 'blocked'
          );
          expect(offered()[0], where).toBe('preferences');
        }
  });

  it('offers Import and export to a server admin on a standalone central server, nowhere else (OMS-REG-CDIO-01.52, .251, .253)', () => {
    const importExport = page('import-export');
    expect(importExport.group).toBe('master-data');
    for (const central of [false, true])
      for (const standalone of [false, true])
        for (const serverAdmin of [false, true]) {
          state.central = central;
          state.standalone = standalone;
          // Held throughout: the server asks for it, the page doesn't.
          state.permissions = new Set([
            'EDIT_CENTRAL_DATA',
            ...(serverAdmin ? ['SERVER_ADMIN'] : []),
          ]);
          const allowed = central && standalone && serverAdmin;
          const where = JSON.stringify({ central, standalone, serverAdmin });
          expect(offered().includes('import-export'), where).toBe(allowed);
          // Blocked, not denied: its address goes to the first page offered,
          // which is Preferences for everyone.
          expect(pageAccess(importExport).kind, where).toBe(
            allowed ? 'ok' : 'blocked'
          );
          expect(offered()[0], where).toBe('preferences');
        }
  });

  it('offers the central-record pages only on a standalone central server, with EDIT_CENTRAL_DATA', () => {
    state.central = true;
    state.permissions = new Set(['EDIT_CENTRAL_DATA', 'SERVER_ADMIN']);
    for (const slug of CENTRAL_RECORD_PAGES)
      expect(offered()).not.toContain(slug);

    state.standalone = true;
    expect(offered()).toEqual(expect.arrayContaining(CENTRAL_RECORD_PAGES));

    state.permissions = new Set(['SERVER_ADMIN']);
    for (const slug of CENTRAL_RECORD_PAGES)
      expect(offered()).not.toContain(slug);
  });

  it('offers Currencies on a standalone central server to a user who may edit central data, nowhere else (OMS-REG-CURR-01.1–.4)', () => {
    const currencies = page('currencies');
    expect(currencies.group).toBe('master-data');
    for (const central of [false, true])
      for (const standalone of [false, true])
        for (const permissions of [
          [],
          ['SERVER_ADMIN'],
          ['EDIT_CENTRAL_DATA'],
        ]) {
          state.central = central;
          state.standalone = standalone;
          state.permissions = new Set(permissions);
          const allowed =
            central && standalone && permissions.includes('EDIT_CENTRAL_DATA');
          const where = JSON.stringify({ central, standalone, permissions });
          expect(offered().includes('currencies'), where).toBe(allowed);
          // Blocked, not denied: its address goes to the first page offered,
          // which is Preferences for everyone.
          expect(pageAccess(currencies).kind, where).toBe(
            allowed ? 'ok' : 'blocked'
          );
          expect(offered()[0], where).toBe('preferences');
        }
  });

  it('offers Users only with EDIT_CENTRAL_DATA AND server admin', () => {
    state.central = true;
    state.standalone = true;
    state.permissions = new Set(['EDIT_CENTRAL_DATA']);
    expect(offered()).not.toContain('users');
    state.permissions = new Set(['SERVER_ADMIN']);
    expect(offered()).not.toContain('users');
    state.permissions = new Set(['EDIT_CENTRAL_DATA', 'SERVER_ADMIN']);
    expect(offered()).toContain('users');
  });

  it('lists the All stores pages with General first, then alphabetically', () => {
    expect(
      CONFIGURE_PAGES.filter(entry => entry.group === 'all-stores').map(
        entry => entry.slug
      )
    ).toEqual([
      'general',
      'custom-fields',
      'equipment',
      'plugins',
      'reports',
      'sync-message',
    ]);
  });

  it('gates Equipment on central, the vaccine module and ASSET_QUERY, never on server admin (OMS-REG-CCE-04.41–.43)', () => {
    const equipment = page('equipment');
    const permissionSets = [
      [],
      ['ASSET_QUERY'],
      ['SERVER_ADMIN', 'EDIT_CENTRAL_DATA'],
    ];
    for (const central of [false, true])
      for (const vaccineModule of [false, true])
        for (const standalone of [false, true])
          for (const permissions of permissionSets) {
            state.central = central;
            state.vaccineModule = vaccineModule;
            state.standalone = standalone;
            state.permissions = new Set(permissions);
            const there = central && vaccineModule;
            const mayRead = permissions.includes('ASSET_QUERY');
            const where = JSON.stringify({
              central,
              vaccineModule,
              standalone,
              permissions,
            });
            expect(offered().includes('equipment'), where).toBe(
              there && mayRead
            );
            // Blocked goes to the first page offered; denied keeps the
            // address and shows the no-permission notice.
            expect(pageAccess(equipment).kind, where).toBe(
              !there ? 'blocked' : mayRead ? 'ok' : 'denied'
            );
          }
  });

  it('offers Immunizations to every user of a central server that shares its central data with legacy mSupply, with the vaccine module on, nowhere else (OMS-REG-IMM-01.84–.87)', () => {
    const immunisations = page('immunisations');
    expect(immunisations.group).toBe('master-data');
    for (const central of [false, true])
      for (const vaccineModule of [false, true])
        for (const standalone of [false, true])
          for (const permissions of [
            [],
            ['SERVER_ADMIN', 'EDIT_CENTRAL_DATA'],
          ]) {
            state.central = central;
            state.vaccineModule = vaccineModule;
            state.standalone = standalone;
            state.permissions = new Set(permissions);
            const there = central && vaccineModule && !standalone;
            const where = JSON.stringify({
              central,
              vaccineModule,
              standalone,
              permissions,
            });
            expect(offered().includes('immunisations'), where).toBe(there);
            // Blocked, not denied: its address goes to the first page offered,
            // which is Preferences for everyone.
            expect(pageAccess(immunisations).kind, where).toBe(
              there ? 'ok' : 'blocked'
            );
            expect(offered()[0], where).toBe('preferences');
          }
  });

  it('offers Activities to every user of any central server, and to nobody on a remote site (OMS-REG-MNG-04.42, .43)', () => {
    const activities = page('activities');
    expect(activities.group).toBe('master-data');
    for (const central of [false, true])
      for (const standalone of [false, true])
        for (const permission of [undefined, 'EDIT_CENTRAL_DATA']) {
          state.central = central;
          state.standalone = standalone;
          state.permissions = new Set(permission ? [permission] : []);
          const where = JSON.stringify({ central, standalone, permission });
          expect(offered().includes('activities'), where).toBe(central);
          // Blocked, not denied: its address goes to the first page offered,
          // which is Preferences for everyone.
          expect(pageAccess(activities).kind, where).toBe(
            central ? 'ok' : 'blocked'
          );
          expect(offered()[0], where).toBe('preferences');
        }
  });

  it('offers General to every user of any central server, and to nobody on a remote site (OMS-REG-GPREF-01.40, .41)', () => {
    const general = page('general');
    expect(general.group).toBe('all-stores');
    for (const central of [false, true])
      for (const standalone of [false, true])
        for (const permission of [undefined, 'EDIT_CENTRAL_DATA']) {
          state.central = central;
          state.standalone = standalone;
          state.permissions = new Set(permission ? [permission] : []);
          const where = JSON.stringify({ central, standalone, permission });
          expect(offered().includes('general'), where).toBe(central);
          // Blocked, not denied: its address goes to the first page offered,
          // which is Preferences for everyone.
          expect(pageAccess(general).kind, where).toBe(
            central ? 'ok' : 'blocked'
          );
          expect(offered()[0], where).toBe('preferences');
        }
  });

  it('leaves out a group none of whose pages are offered', () => {
    state.central = true;
    state.standalone = true;
    // No permissions: Access (Users, Sites) has nothing to show.
    const groups = offeredGroups().map(entry => entry.group);
    expect(groups).not.toContain('access');
    expect(groups).toContain('store');
  });
});

describe('on each kind of server', () => {
  const SERVERS = [
    { name: 'a remote site', central: false, standalone: false },
    {
      name: 'a central server with legacy mSupply',
      central: true,
      standalone: false,
    },
    { name: 'a standalone central server', central: true, standalone: true },
  ];

  describe.each(SERVERS)('$name', server => {
    beforeEach(() => {
      state.central = server.central;
      state.standalone = server.standalone;
    });

    it('offers Preferences to every user, under You and your device (OMS-REG-SET-01.23)', () => {
      for (const permissions of [[], ['SERVER_ADMIN']]) {
        state.permissions = new Set(permissions);
        expect(offered()).toContain('preferences');
        expect(page('preferences').group).toBe('you-and-your-device');
      }
    });

    it('offers Configuration to a Server Admin on a central server only, under This server, and opens Preferences for anyone else (OMS-REG-SET-05.24, .86)', () => {
      const configuration = page('configuration');
      expect(configuration.group).toBe('this-server');
      // The two permissions its buttons need don't offer the page by themselves.
      for (const permissions of [
        [],
        ['EDIT_CENTRAL_DATA', 'NAME_PROPERTIES_MUTATE'],
      ]) {
        state.permissions = new Set(permissions);
        expect(offered()).not.toContain('configuration');
        expect(pageAccess(configuration).kind).toBe('blocked');
        expect(offered()[0]).toBe('preferences');
      }
      state.permissions = new Set(['SERVER_ADMIN']);
      expect(offered().includes('configuration')).toBe(server.central);
      expect(pageAccess(configuration).kind).toBe(
        server.central ? 'ok' : 'blocked'
      );
    });

    it('offers Health Supply Hub to a Server Admin on a central server only, and opens Preferences for anyone else (OMS-REG-PRCM-HSH-01.6)', () => {
      expect(offered()).not.toContain('health-supply-hub');
      expect(pageAccess(page('health-supply-hub')).kind).toBe('blocked');
      expect(offered()[0]).toBe('preferences');
      state.permissions = new Set(['SERVER_ADMIN']);
      expect(offered().includes('health-supply-hub')).toBe(server.central);
      expect(pageAccess(page('health-supply-hub')).kind).toBe(
        server.central ? 'ok' : 'blocked'
      );
    });

    it('offers Backups & support to a Server Admin only, and says no permission to anyone else (OMS-REG-SET-03.14)', () => {
      expect(offered()).not.toContain('backups-support');
      expect(pageAccess(page('backups-support')).kind).toBe('denied');
      state.permissions = new Set(['SERVER_ADMIN']);
      expect(offered()).toContain('backups-support');
      expect(pageAccess(page('backups-support')).kind).toBe('ok');
    });

    it('offers Reports under All stores to a Server Admin on a central server only, and opens Preferences for anyone else (OMS-REG-MNG-06.40, .41)', () => {
      expect(page('reports').group).toBe('all-stores');
      expect(offered()).not.toContain('reports');
      expect(pageAccess(page('reports')).kind).toBe('blocked');
      expect(offered()[0]).toBe('preferences');
      state.permissions = new Set(['SERVER_ADMIN']);
      expect(offered().includes('reports')).toBe(server.central);
      expect(pageAccess(page('reports')).kind).toBe(
        server.central ? 'ok' : 'blocked'
      );
      expect(offered()[0]).toBe('preferences');
    });

    it('offers Sync to a Server Admin only, under This server, and says no permission to anyone else (OMS-REG-SET-02.11)', () => {
      expect(page('sync').group).toBe('this-server');
      expect(offered()).not.toContain('sync');
      expect(pageAccess(page('sync')).kind).toBe('denied');
      state.permissions = new Set(['SERVER_ADMIN']);
      expect(offered()).toContain('sync');
      expect(pageAccess(page('sync')).kind).toBe('ok');
    });

    it('offers Devices to every user, under You and your device (OMS-REG-SET-05.85)', () => {
      for (const permissions of [[], ['SERVER_ADMIN']]) {
        state.permissions = new Set(permissions);
        expect(offered()).toContain('devices');
        expect(page('devices').group).toBe('you-and-your-device');
      }
    });
  });
});

describe("a page's URL", () => {
  it('finds the page under configure/<slug>, records beneath it included', () => {
    expect(pageForPath('configure/units')?.slug).toBe('units');
    expect(pageForPath('configure/immunisations/prog-1')?.slug).toBe(
      'immunisations'
    );
    expect(pageForPath('configure/nope')).toBeUndefined();
    expect(pageForPath('manage/units')).toBeUndefined();
  });

  it('is blocked when a capability gate fails, denied when only the permission is missing', () => {
    expect(pageAccess(page('units')).kind).toBe('blocked');
    expect(pageAccess(page('preferences')).kind).toBe('ok');
    expect(pageAccess(page('sync')).kind).toBe('denied');
    state.central = true;
    state.vaccineModule = true;
    expect(pageAccess(page('equipment')).kind).toBe('denied');
    state.permissions = new Set(['ASSET_QUERY']);
    expect(pageAccess(page('equipment')).kind).toBe('ok');
  });
});

describe('left out of Independent open mSupply', () => {
  it('drops Immunisations and Indicators & demographics on an independent central, as programs are', () => {
    state.central = true;
    state.vaccineModule = true;
    state.standalone = true;
    state.permissions = new Set(['SERVER_ADMIN', 'EDIT_CENTRAL_DATA']);
    expect(offered()).not.toContain('immunisations');
    expect(offered()).not.toContain('indicators-demographics');
    expect(pageAccess(page('immunisations')).kind).toBe('blocked');
    expect(pageAccess(page('indicators-demographics')).kind).toBe('blocked');
  });

  it('keeps them on a central with legacy mSupply', () => {
    state.central = true;
    state.vaccineModule = true;
    expect(offered()).toEqual(
      expect.arrayContaining(['immunisations', 'indicators-demographics'])
    );
  });
});

describe('old addresses', () => {
  const target = (from: string) =>
    CONFIGURE_REDIRECTS.find(redirect => redirect.from === from)?.to;

  // OMS-REG-SET-01.22 (Settings), OMS-REG-SET-05.84 (Test scanner).
  it('sends each old Settings, Manage and Programs page to its Configure page', () => {
    expect(target('settings')).toBe('preferences');
    expect(target('settings/test-scanner')).toBe('devices/test-scanner');
    expect(target('manage/stores')).toBe('store-general');
    // OMS-REG-GPREF-01.42
    expect(target('manage/global-preferences')).toBe('general');
    // OMS-REG-MNG-04.44
    expect(target('manage/campaigns')).toBe('activities');
    // OMS-REG-CCE-04.45
    expect(target('manage/equipment')).toBe('equipment');
    // OMS-REG-CDIO-01.252
    expect(target('manage/central-data')).toBe('import-export');
    // OMS-REG-MNG-07.86
    expect(target('manage/plugins')).toBe('plugins');
    // OMS-REG-HLP-01.40
    expect(target('manage/help-documents')).toBe('help-documents');
    // OMS-REG-MNG-06.42
    expect(target('manage/reports')).toBe('reports');
    // OMS-REG-MNG-05.32
    expect(target('manage/sync-message')).toBe('sync-message');
    // OMS-FUN-SYC-002.47
    expect(target('manage/sites')).toBe('sites');
    expect(target('programs/immunisations')).toBe('immunisations');
  });

  it('covers every page the old menu had under Manage and Programs', () => {
    const oldManage = [
      'stores',
      'indicators-demographics',
      'global-preferences',
      'equipment',
      'campaigns',
      'custom-fields',
      'sites',
      'central-data',
      'reports',
      'sync-message',
      'plugins',
      'help-documents',
    ].map(path => `manage/${path}`);
    for (const from of [...oldManage, 'programs/immunisations', 'settings'])
      expect(target(from)).toBeDefined();
  });

  it('only redirects from addresses plugin validation reserves', () => {
    for (const redirect of CONFIGURE_REDIRECTS)
      expect(CONFIGURE_LEGACY_PATHS).toContain(redirect.from.split('/')[0]);
  });

  it('puts the more specific address first', () => {
    const from = CONFIGURE_REDIRECTS.map(redirect => redirect.from);
    expect(from.indexOf('settings/test-scanner')).toBeLessThan(
      from.indexOf('settings')
    );
  });
});
