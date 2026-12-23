/*
 * THE CONFIGURE REGISTRY (#3326) — every page of the Configure area, in index
 * order. The index down the side, who sees each page (and so whether its URL
 * renders it), the command palette's rows, the tab title and the redirects
 * from the old Settings / Manage / Programs addresses are ALL derived from
 * this list. Each page's screen is mounted by its entry in PAGE_ROUTES
 * (configureRoutes.tsx), which the compiler holds to exactly these slugs.
 * (Two files only because this one must load without the router: the palette
 * and the tab title read it, and their tests run with no DOM.)
 *
 * ── Swapping a placeholder for the real page ──────────────────────────────
 * 1. Your page lives in its own folder, `sections/configure/<slug>/`; its
 *    `index.tsx` default-exports the screen — replace the placeholder there.
 *    Copy Units (`configure/units/`): ConfigurePageFrame + DataTable +
 *    RecordEditDialog from `configure/shared/`, and a `<slug>Editor.ts` with
 *    the draft, the inputs and the error-typename → field table.
 * 2. Only if your page has screens under it (a record at `<slug>/:id`),
 *    change your line in configureRoutes.tsx from `onePage(...)` to a tree:
 *      'your-slug': () => (<>
 *        <Route path="/" component={YourList} />
 *        <Route path="/:id" component={YourRecord} />
 *      </>),
 * 3. Change nothing in this file unless your page's label or gate changes.
 *    `gates` and `permission` decide who sees it (`pageOffered`).
 * ──────────────────────────────────────────────────────────────────────────
 *
 * Existing screens hosted here keep EXACTLY the gates they had in the app menu
 * (navConfig before #3326: a Manage child composed `central` with its own
 * gate), so moving them took nobody's access away and gave none.
 */
import type { LocaleKey } from '@/intl';
import type { UserPermission } from '@/store/storeContext';
import type { NavCapability } from '@/nav/navConfig';
import { capabilityPasses, permissionPasses } from '@/nav/navGates';

/** The index's groups, in the order they are shown. */
export const CONFIGURE_GROUPS = [
  'you-and-your-device',
  'this-server',
  'store',
  'all-stores',
  'master-data',
  'access',
] as const;

export type ConfigureGroup = (typeof CONFIGURE_GROUPS)[number];

export const GROUP_LABEL_KEYS: Record<ConfigureGroup, LocaleKey> = {
  'you-and-your-device': 'configure.group.you-and-your-device',
  'this-server': 'configure.group.this-server',
  store: 'configure.group.store',
  'all-stores': 'configure.group.all-stores',
  'master-data': 'configure.group.master-data',
  access: 'configure.group.access',
};

/** Every page's slug: its address (`/configure/<slug>`) and, for a page
 *  built for Configure, its folder. */
export type ConfigureSlug =
  | 'preferences'
  | 'devices'
  | 'sync'
  | 'appearance'
  | 'backups-support'
  | 'configuration'
  | 'health-supply-hub'
  | 'store-records'
  | 'store-general'
  | 'store-features'
  | 'store-stock'
  | 'store-ordering'
  | 'store-shipments'
  | 'store-dispensing'
  | 'general'
  | 'custom-fields'
  | 'plugins'
  | 'reports'
  | 'sync-message'
  | 'abbreviations'
  | 'activities'
  | 'currencies'
  | 'customers-suppliers'
  | 'diagnoses'
  | 'equipment'
  | 'help-documents'
  | 'immunisations'
  | 'import-export'
  | 'indicators-demographics'
  | 'item-categories'
  | 'item-warnings'
  | 'items'
  | 'location-types'
  | 'master-lists'
  | 'reasons'
  | 'units'
  | 'vvm-statuses'
  | 'users'
  | 'sites';

export interface ConfigurePage {
  slug: ConfigureSlug;
  group: ConfigureGroup;
  labelKey: LocaleKey;
  /** Capability gates, ALL of which must pass (navGates' vocabulary). Failing
   *  one, the page is absent and its URL goes to the first page offered. */
  gates?: NavCapability[];
  /** The read permission it needs. Without it the page is absent from the
   *  index, and its URL shows the no-permission notice (as navConfig's). */
  permission?: UserPermission;
  /** The palette's row name where "Go to: <label>" would be ambiguous. */
  cmdkKey?: LocaleKey;
  /** Old addresses that now land here: `from` (store-relative) redirects to
   *  this page, or to `to` beneath it; anything after `from` rides along. */
  redirects?: { from: string; to?: string }[];
}

// The central-record pages (Phase 1 of running open mSupply without legacy
// mSupply): only where this server owns its central data, only for a user
// who may edit it.
const CENTRAL_DATA: NavCapability[] = ['standaloneCentralData'];

export const CONFIGURE_PAGES: ConfigurePage[] = [
  // ── You and your device ── (Display and Devices were for every user)
  {
    slug: 'preferences',
    group: 'you-and-your-device',
    labelKey: 'configure.page.preferences',
    redirects: [{ from: 'settings' }],
  },
  {
    slug: 'devices',
    group: 'you-and-your-device',
    labelKey: 'heading.devices',
    redirects: [{ from: 'settings/test-scanner', to: 'test-scanner' }],
  },

  // ── This server ── (settings/sectionVisibility.ts's rules: Sync,
  // Appearance and Support need Server Admin; Configuration and HSH also
  // central)
  {
    slug: 'sync',
    group: 'this-server',
    labelKey: 'configure.page.sync',
    permission: 'SERVER_ADMIN',
  },
  {
    // The server's Custom theme and Custom logo, for everyone using it: the
    // Server Admin rows that were on Preferences.
    slug: 'appearance',
    group: 'this-server',
    labelKey: 'configure.page.appearance',
    permission: 'SERVER_ADMIN',
  },
  {
    slug: 'backups-support',
    group: 'this-server',
    labelKey: 'configure.page.backups-support',
    permission: 'SERVER_ADMIN',
  },
  {
    slug: 'configuration',
    group: 'this-server',
    labelKey: 'heading.configuration',
    gates: ['centralAdmin'],
  },
  {
    slug: 'health-supply-hub',
    group: 'this-server',
    labelKey: 'heading.health-supply-hub',
    gates: ['centralAdmin'],
  },

  // ── Store ── (Stores, then one store's pages, as the prototype has them)
  {
    // Every store: add one, and open one on its Store pages below.
    slug: 'store-records',
    group: 'store',
    labelKey: 'stores',
    gates: CENTRAL_DATA,
  },
  // One store's pages: the store you are signed in to, or the one chosen with
  // `?store=` (from Stores, or the switcher on each page). On any central
  // server, as the facility register (Store properties) they replace was.
  // Each card on them says itself what it needs to be edited.
  {
    slug: 'store-general',
    group: 'store',
    labelKey: 'label.general',
    gates: ['central'],
    // Shares its label with All stores › General.
    cmdkKey: 'cmdk.goto-configure-store-general',
    redirects: [{ from: 'manage/stores' }],
  },
  {
    slug: 'store-features',
    group: 'store',
    labelKey: 'configure.store-records.group.features',
    // Only the legacy store preferences (the modules) sit here, which only
    // an independent central saves.
    gates: CENTRAL_DATA,
  },
  {
    slug: 'store-stock',
    group: 'store',
    labelKey: 'configure.store-records.group.stock',
    gates: ['central'],
  },
  {
    slug: 'store-ordering',
    group: 'store',
    labelKey: 'title.ordering',
    gates: ['central'],
  },
  {
    slug: 'store-shipments',
    group: 'store',
    labelKey: 'configure.store-records.group.shipments',
    gates: ['central'],
  },
  {
    slug: 'store-dispensing',
    group: 'store',
    labelKey: 'dispensing',
    gates: ['central'],
  },

  // ── All stores ── (General first, then alphabetical)
  {
    slug: 'general',
    group: 'all-stores',
    labelKey: 'configure.page.general',
    gates: ['central'],
    redirects: [{ from: 'manage/global-preferences' }],
  },
  {
    slug: 'custom-fields',
    group: 'all-stores',
    labelKey: 'custom-fields',
    gates: ['centralAdmin'],
    redirects: [{ from: 'manage/custom-fields' }],
  },
  {
    slug: 'plugins',
    group: 'all-stores',
    labelKey: 'plugins',
    gates: ['centralAdmin'],
    redirects: [{ from: 'manage/plugins' }],
  },
  {
    slug: 'reports',
    group: 'all-stores',
    labelKey: 'reports',
    gates: ['centralAdmin'],
    // Shares its label with the top-level Reports destination.
    cmdkKey: 'cmdk.goto-manage-reports',
    redirects: [{ from: 'manage/reports' }],
  },
  {
    slug: 'sync-message',
    group: 'all-stores',
    labelKey: 'sync-message',
    gates: ['centralAdmin'],
    redirects: [{ from: 'manage/sync-message' }],
  },

  // ── Master data ── (alphabetical)
  {
    slug: 'abbreviations',
    group: 'master-data',
    labelKey: 'configure.page.abbreviations',
    gates: CENTRAL_DATA,
  },
  {
    slug: 'activities',
    group: 'master-data',
    labelKey: 'label.activities',
    gates: ['central'],
    redirects: [{ from: 'manage/campaigns' }],
  },
  {
    slug: 'currencies',
    group: 'master-data',
    labelKey: 'label.currencies',
    gates: CENTRAL_DATA,
  },
  {
    slug: 'customers-suppliers',
    group: 'master-data',
    labelKey: 'configure.page.customers-suppliers',
    gates: CENTRAL_DATA,
  },
  {
    slug: 'diagnoses',
    group: 'master-data',
    labelKey: 'configure.page.diagnoses',
    gates: CENTRAL_DATA,
  },
  {
    // The same register as Cold chain › Equipment, unscoped by store — so it
    // takes the same read permission (navConfig's Manage › Equipment).
    slug: 'equipment',
    group: 'master-data',
    labelKey: 'manage-equipment',
    gates: ['central', 'vaccineModule'],
    permission: 'ASSET_QUERY',
    redirects: [{ from: 'manage/equipment' }],
  },
  {
    slug: 'help-documents',
    group: 'master-data',
    labelKey: 'help-documents',
    gates: ['centralAdmin'],
    redirects: [{ from: 'manage/help-documents' }],
  },
  {
    slug: 'immunisations',
    group: 'master-data',
    labelKey: 'label.programs-immunisations',
    // Left out of Independent open mSupply, as programs are.
    gates: ['legacyCentral', 'vaccineModule'],
    redirects: [{ from: 'programs/immunisations' }],
  },
  {
    slug: 'import-export',
    group: 'master-data',
    labelKey: 'central-data',
    gates: ['standaloneCentralAdmin'],
    redirects: [{ from: 'manage/central-data' }],
  },
  {
    slug: 'indicators-demographics',
    group: 'master-data',
    labelKey: 'indicators-demographics',
    // Left out of Independent open mSupply, as programs are.
    gates: ['legacyCentral', 'vaccineModule'],
    redirects: [{ from: 'manage/indicators-demographics' }],
  },
  {
    slug: 'item-categories',
    group: 'master-data',
    labelKey: 'configure.page.item-categories',
    gates: CENTRAL_DATA,
  },
  {
    slug: 'item-warnings',
    group: 'master-data',
    labelKey: 'configure.page.item-warnings',
    gates: CENTRAL_DATA,
  },
  {
    slug: 'items',
    group: 'master-data',
    labelKey: 'items',
    gates: CENTRAL_DATA,
    cmdkKey: 'cmdk.goto-configure-items',
  },
  {
    slug: 'location-types',
    group: 'master-data',
    labelKey: 'configure.page.location-types',
    gates: CENTRAL_DATA,
  },
  {
    slug: 'master-lists',
    group: 'master-data',
    labelKey: 'master-lists',
    gates: CENTRAL_DATA,
    cmdkKey: 'cmdk.goto-configure-master-lists',
  },
  {
    slug: 'reasons',
    group: 'master-data',
    labelKey: 'configure.page.reasons',
    gates: CENTRAL_DATA,
  },
  {
    slug: 'units',
    group: 'master-data',
    labelKey: 'label.units',
    gates: CENTRAL_DATA,
  },
  {
    slug: 'vvm-statuses',
    group: 'master-data',
    labelKey: 'configure.page.vvm-statuses',
    gates: CENTRAL_DATA,
  },

  // ── Access ── (Users first, not alphabetical)
  {
    slug: 'users',
    group: 'access',
    labelKey: 'configure.page.users',
    // Central data AND a server admin (standaloneCentralAdmin's semantics).
    gates: ['standaloneCentralData', 'standaloneCentralAdmin'],
  },
  {
    slug: 'sites',
    group: 'access',
    labelKey: 'sites',
    gates: ['centralAdmin'],
    // What the server asks for to read or change a site.
    permission: 'EDIT_CENTRAL_DATA',
    redirects: [{ from: 'manage/sites' }],
  },
];

/** Whether this user, in this store on this server, is offered the page.
 *  Reactive (reads store context and server info): call in a memo/render. */
export const pageOffered = (page: ConfigurePage): boolean =>
  (page.gates ?? []).every(gate => capabilityPasses(gate)) &&
  permissionPasses(page);

/** The pages offered, in index order. */
export const offeredPages = (): ConfigurePage[] =>
  CONFIGURE_PAGES.filter(pageOffered);

/** The index: each group with the pages offered in it; a group with none is
 *  left out. */
export const offeredGroups = (): {
  group: ConfigureGroup;
  pages: ConfigurePage[];
}[] => {
  const offered = offeredPages();
  return CONFIGURE_GROUPS.map(group => ({
    group,
    pages: offered.filter(page => page.group === group),
  })).filter(entry => entry.pages.length > 0);
};

/** The page a `configure/<slug>/…` store-relative path is on, if any. */
export const pageForPath = (
  relativePath: string
): ConfigurePage | undefined => {
  const [area, slug] = relativePath.split('/');
  return area === 'configure'
    ? CONFIGURE_PAGES.find(page => page.slug === slug)
    : undefined;
};

/**
 * Whether a page's URL may render it — the same verdicts as the app's router
 * (nav/navGates routeAccess): `blocked` when a capability gate fails (the
 * Configure layout then goes to the first page offered), `denied` when only
 * the permission is missing (the no-permission notice, the URL kept).
 */
export const pageAccess = (
  page: ConfigurePage
): { kind: 'ok' } | { kind: 'blocked' } | { kind: 'denied' } => {
  if (!(page.gates ?? []).every(gate => capabilityPasses(gate)))
    return { kind: 'blocked' };
  if (!permissionPasses(page)) return { kind: 'denied' };
  return { kind: 'ok' };
};

/** Every old address that now redirects into Configure, most specific
 *  first: `from` is store-relative, `to` the path under `configure/`. */
export const CONFIGURE_REDIRECTS: { from: string; to: string }[] =
  CONFIGURE_PAGES.flatMap(page =>
    (page.redirects ?? []).map(redirect => ({
      from: redirect.from,
      to: redirect.to ? `${page.slug}/${redirect.to}` : page.slug,
    }))
  ).sort((a, b) => b.from.length - a.from.length);
