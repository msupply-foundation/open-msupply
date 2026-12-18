import { lazy, type Component, type JSX } from 'solid-js';
import { Route } from '@solidjs/router';
import type { ConfigureSlug } from './configurePages';
import { facilityRegisterRoutes } from '../names';
import { coldChainEquipmentRoutes } from '../cold-chain-equipment';
import { helpDocumentsRoutes } from '../help';
import { sitesRoutes } from '../sites';
import { centralDataRoutes } from '../central-data';
import { globalPreferencesRoutes } from '../global-preferences';
import { customFieldsRoutes } from '../custom-fields';
import { demographicsRoutes } from '../demographics';
import { immunisationProgramsRoutes } from '../immunisation-programs';
import { manageReportsRoutes } from '../manage-reports';
import { syncMessageRoutes } from '../sync-message';
import { pluginManagementRoutes } from '../plugin-management';
import { campaignsRoutes } from '../campaigns';
import { customersSuppliersRoutes } from './customers-suppliers/routes';
import { masterListsRoutes } from './master-lists/routes';

/*
 * Each Configure page's route tree, mounted at `/configure/<slug>` — the
 * registry's (configurePages.ts) other half. A Record over ConfigureSlug, so a
 * page in the registry with no screen here, or a screen here for no page,
 * does not compile. Screens are lazy: each page is its own chunk.
 */

/** A page that is one screen, nothing beneath it. */
const onePage = (component: Component) => () => (
  <Route path="/" component={component} />
);

// The Settings sections, each now its own page (sections/settings stays the
// owner of what is inside them).
const PreferencesPage = lazy(() => import('./settings-pages/PreferencesPage'));
const DevicesPage = lazy(() => import('./settings-pages/DevicesPage'));
const TestScannerPage = lazy(
  () => import('../settings/devices/TestScannerPage')
);
const SyncPage = lazy(() => import('./settings-pages/SyncPage'));
const AppearancePage = lazy(() => import('./settings-pages/AppearancePage'));
const SupportPage = lazy(() => import('./settings-pages/SupportPage'));
const ConfigurationPage = lazy(
  () => import('./settings-pages/ConfigurationPage')
);
const HshPage = lazy(() => import('./settings-pages/HshPage'));
// Store › Stores: the list, and a store's page beneath it.
const StoreRecordsList = lazy(() => import('./store-records'));
const StoreRecordPage = lazy(() => import('./store-records/StoreRecordPage'));

export const PAGE_ROUTES: Record<ConfigureSlug, () => JSX.Element> = {
  preferences: onePage(PreferencesPage),
  devices: () => (
    <>
      <Route path="/" component={DevicesPage} />
      <Route path="/test-scanner" component={TestScannerPage} />
    </>
  ),
  sync: onePage(SyncPage),
  appearance: onePage(AppearancePage),
  'backups-support': onePage(SupportPage),
  configuration: onePage(ConfigurationPage),
  'health-supply-hub': onePage(HshPage),
  'store-records': () => (
    <>
      <Route path="/" component={StoreRecordsList} />
      <Route path="/:id" component={StoreRecordPage} />
    </>
  ),
  stores: facilityRegisterRoutes,
  general: globalPreferencesRoutes,
  'custom-fields': customFieldsRoutes,
  plugins: pluginManagementRoutes,
  reports: manageReportsRoutes,
  'sync-message': syncMessageRoutes,
  abbreviations: onePage(lazy(() => import('./abbreviations'))),
  activities: campaignsRoutes,
  currencies: onePage(lazy(() => import('./currencies'))),
  'customers-suppliers': customersSuppliersRoutes,
  diagnoses: onePage(lazy(() => import('./diagnoses'))),
  equipment: coldChainEquipmentRoutes,
  'help-documents': helpDocumentsRoutes,
  immunisations: immunisationProgramsRoutes,
  'import-export': centralDataRoutes,
  'indicators-demographics': demographicsRoutes,
  'item-categories': onePage(lazy(() => import('./item-categories'))),
  'item-warnings': onePage(lazy(() => import('./item-warnings'))),
  items: () => (
    <>
      <Route path="/" component={lazy(() => import('./items'))} />
      <Route
        path="/:id"
        component={lazy(() => import('./items/ItemRecordPage'))}
      />
    </>
  ),
  'location-types': onePage(lazy(() => import('./location-types'))),
  'master-lists': masterListsRoutes,
  reasons: onePage(lazy(() => import('./reasons'))),
  units: onePage(lazy(() => import('./units'))),
  'vvm-statuses': onePage(lazy(() => import('./vvm-statuses'))),
  users: () => (
    <>
      <Route path="/" component={lazy(() => import('./users'))} />
      <Route path="/:id" component={lazy(() => import('./users/UserPage'))} />
    </>
  ),
  sites: sitesRoutes,
};
