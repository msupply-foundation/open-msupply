import {
  createEffect,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import type { Component, JSX } from 'solid-js';
import { I18nProvider } from '@kobalte/core/i18n';
import {
  Navigate,
  Route,
  Router,
  useLocation,
  useParams,
} from '@solidjs/router';
import { graphqlFetch } from './api/graphql';
import { detectLocale, initialiseLocale, isRtl, locale, t } from './intl';
import { InitialisationStatusAtStartup } from './api/initialisation.generated';
import { fetchServerInfo } from './api/serverInfo';
import { fetchDisplaySettings } from './api/displaySettings';
import { authUser, checkAuth, startActivityTracking } from './auth/authContext';
import { InitialisationPage } from './initialisation/InitialisationPage';
import { resolveStorePath, StoreGuardLayout } from './store/StoreGuardLayout';
import {
  DASHBOARD_LEGACY_PATH,
  DISPENSING_LEGACY_PATH,
  navDestinations,
} from './nav/navConfig';
import { dispensingHref, storeHomeHref } from './nav/legacyPaths';
import { documentHref, routerBase } from './nav/storeRelativePath';
import { ScreenErrorBoundary } from './nav/ScreenErrorBoundary';
import { DashboardPage } from './sections/dashboard';
import { stocktakesRoutes } from './sections/stocktakes';
import { stockMovementsRoutes } from './sections/stock-movements';
import { customersRoutes, suppliersRoutes } from './sections/names';
import { locationsRoutes } from './sections/locations';
import { customerReturnsRoutes } from './sections/customer-returns';
import { supplierReturnsRoutes } from './sections/supplier-returns';
import { stockRoutes } from './sections/stock';
import { outboundShipmentsRoutes } from './sections/outbound-shipments';
import { inboundShipmentsRoutes } from './sections/inbound-shipments';
import { purchaseOrdersRoutes } from './sections/purchase-orders';
import { procurementRoutes } from './sections/procurement';
import { procurementOverviewRoutes } from './sections/procurement-overview';
import { internalOrdersRoutes } from './sections/internal-orders';
import { requisitionsRoutes } from './sections/requisitions';
import { rnrFormsRoutes } from './sections/rnr-forms';
import { itemsRoutes } from './sections/items';
import { assetCatalogueRoutes } from './sections/asset-catalogue';
import { patientsRoutes } from './sections/patients';
import { encountersRoutes } from './sections/encounters';
import { cliniciansRoutes } from './sections/clinicians';
import { coldChainSensorsRoutes } from './sections/cold-chain-sensors';
import { coldChainMonitoringRoutes } from './sections/cold-chain-monitoring';
import { coldChainEquipmentRoutes } from './sections/cold-chain-equipment';
import { prescriptionsRoutes } from './sections/prescriptions';
import { prescriptionRequestsRoutes } from './sections/prescription-requests';
import { masterListsRoutes } from './sections/master-lists';
import { reportsRoutes } from './sections/reports';
import { helpRoutes } from './sections/help';
import { configureRoutes, ConfigureRedirect } from './sections/configure';
import { CONFIGURE_REDIRECTS } from './sections/configure/configurePages';
import { ShellLayout } from './nav/ShellLayout';
import { EntryPage } from './nav/EntryPage';
import { LoginPage } from './auth/LoginPage';
import { prefersOldUi } from './preferredFrontend';
import { ReLoginModal } from './auth/ReLoginModal';
import { NoSiteAccessModal } from './auth/NoSiteAccessModal';
import { Alert } from './ui/elements/feedback/Alert';
import { Button } from './ui/elements/buttons/Button';
import { UnexpectedErrorModal } from './UnexpectedErrorModal';
import { StaleBundleModal } from './StaleBundleModal';
import { ManualScanInput } from './platform/ManualScanInput';
import { CameraScanOverlay } from './platform/CameraScanOverlay';
import { startStaleBundleWatch } from './staleBundle';
import { startKeepingFocusedFieldInView } from './ui/utils/keepFocusedFieldInView';
import { PluginGate } from './plugins/PluginGate';
import { LegacyTableImportGate } from './legacyTableImport/LegacyTableImportGate';
import { pluginPageRoutes } from './plugins/pluginPages';
import styles from './ui/styles/shared.module.css';

// 'failed' is what the loading phase becomes once a startup pass cannot
// complete (spec, Startup sequence): the loading state claims the app is
// starting, and once it can't, saying so with a way to re-run is the only
// honest thing left. Without it a failed pass sat on a bare "Loading…" for good
// — reachable in practice by dismissing the permission-denied modal, whose OK
// is a dismiss.
type Phase = 'loading' | 'failed' | 'initialisation' | 'operational';

// Nav destinations that have a real, implemented section
// (kdd/explicit-composition: one traceable place to see which sections are
// built). Keyed by their navConfig path; each value is a factory returning the
// section's nested route tree (list + detail etc.), whose view components are
// lazy. Every other destination falls back to EntryPage.
const sectionRoutes: Record<string, () => JSX.Element> = {
  // Home is the store root, so its registry path is '' and its route is the
  // `/` below — it takes no entry here (see the Home route in the tree).
  'inventory/stocktakes': stocktakesRoutes,
  'inventory/stock-movement': stockMovementsRoutes,
  'distribution/customers': customersRoutes,
  'replenishment/suppliers': suppliersRoutes,
  'inventory/locations': locationsRoutes,
  'distribution/customer-return': customerReturnsRoutes,
  'replenishment/supplier-return': supplierReturnsRoutes,
  'inventory/stock': stockRoutes,
  'distribution/outbound-shipment': outboundShipmentsRoutes,
  'distribution/customer-requisition': requisitionsRoutes,
  'replenishment/internal-order': internalOrdersRoutes,
  'replenishment/r-and-r-forms': rnrFormsRoutes,
  'replenishment/inbound-shipment': inboundShipmentsRoutes,
  'replenishment/purchase-order': purchaseOrdersRoutes,
  // Procurement is one destination built by two verticals: the tenders list
  // (procurement/overview) at `/` and a tender's page (procurement) at `/:id`.
  'replenishment/procurement': () => (
    <>
      {procurementOverviewRoutes()}
      {procurementRoutes()}
    </>
  ),
  'catalogue/assets': assetCatalogueRoutes,
  'catalogue/items': itemsRoutes,
  'catalogue/master-lists': masterListsRoutes,
  'dispensary/patients': patientsRoutes,
  'dispensary/encounter': encountersRoutes,
  'dispensary/clinicians': cliniciansRoutes,
  // ONE section, TWO destinations: the same list and detail screens, differing
  // only in whether the list is pinned to the active store (spec/cold-chain-
  // equipment › rules § the two destinations).
  'cold-chain/equipment': coldChainEquipmentRoutes,
  'cold-chain/sensors': coldChainSensorsRoutes,
  'cold-chain/monitoring': coldChainMonitoringRoutes,
  'dispensary/dispensing': prescriptionsRoutes,
  'dispensary/prescription-request': prescriptionRequestsRoutes,
  reports: reportsRoutes,
  help: helpRoutes,
  // Settings, the Manage section and Programs › Immunisations, gathered into
  // one area (#3326) with its own page registry and index
  // (sections/configure/configurePages.ts).
  configure: configureRoutes,
};

/**
 * The legacy `/{storeId}/dashboard` address, answered with the screen it names.
 * Home moved to the store root (spec/navigation § the registry), so this keeps
 * every bookmark, shared link and printed URL made before the move working —
 * arriving at the canonical URL rather than at the not-found page. The query
 * and fragment ride along, so nothing the address was carrying is dropped on
 * the way (`location` supplies both).
 */
const DashboardRedirect: Component = () => {
  const params = useParams();
  const location = useLocation();
  return <Navigate href={storeHomeHref(params['storeId'] ?? '', location)} />;
};

/**
 * The legacy `/{storeId}/dispensary/prescription` addresses, answered with the
 * screen they name. The dispensing vertical was relabelled "Dispensing" and its
 * path moved with the label (issue #551), so this keeps every bookmark, shared
 * link and plugin deep link made under the old segment working — including the
 * detail addresses, whose trailing segments are carried across unchanged, and
 * the `?query=…` a filtered, sorted or paged list keeps its state in, which
 * would otherwise be answered with the unfiltered list.
 */
const DispensingRedirect: Component = () => {
  const params = useParams();
  const location = useLocation();
  return (
    <Navigate
      href={dispensingHref(params['storeId'] ?? '', params['rest'], location)}
    />
  );
};

export const App: Component = () => {
  // Issue #1075: checked before ANY startup work, including the auth check —
  // the two UIs share one session cookie, so a device that switched to old UI
  // is very often still authenticated here too. Gating only the unauthenticated
  // login fallback would never fire in that case: this app would happily render
  // its own authenticated shell (store selection, dashboard, ...) instead of
  // bouncing to the sibling old UI. A Solid component's setup body runs once,
  // so bailing out here before creating any signal is safe — there's no
  // re-render to skip a hook on.
  if (prefersOldUi()) {
    location.replace('/old-ui/');
    return null;
  }

  const [phase, setPhase] = createSignal<Phase>('loading');

  // Spec (Startup Flow): initialisation status → me check → login or routing.
  // The original URL is never navigated away from, so the destination is
  // respected.
  const runStartup = async () => {
    setPhase('loading');
    // Load the detected locale's dictionary before anything renders, so the app
    // never flashes untranslated keys. Failures leave an empty dictionary and
    // t() falls back to keys — startup continues regardless.
    await initialiseLocale(detectLocale());
    // Server role resolves alongside the status check so the phase-visibility
    // matrix (spec/sync-modal) is answerable before either surface renders;
    // re-running startup re-reads it (initialising as central changes it).
    // Site branding rides along for the same reason: the login and
    // initialisation screens are themed, so it must land before they render.
    const [status] = await Promise.all([
      graphqlFetch(InitialisationStatusAtStartup, {}),
      fetchServerInfo(),
      fetchDisplaySettings(),
    ]);
    // The failure itself is described by the global modal; this pass just can't
    // continue, so it ends on the startup-failed surface offering to re-run.
    if (status.kind !== 'success') {
      setPhase('failed');
      return;
    }
    if (status.data.initialisationStatus.status !== 'INITIALISED') {
      setPhase('initialisation');
      return;
    }
    // checkAuth() is false only when the check neither settled nor came back
    // unauthenticated — a globally handled failure, so the same dead end.
    if (await checkAuth()) setPhase('operational');
    else setPhase('failed');
  };

  onMount(() => {
    void runStartup();
    const stopTracking = startActivityTracking();
    const stopStaleBundleWatch = startStaleBundleWatch();
    // The on-screen keyboard shrinking the page must not leave the focused
    // field under it, however the field got focus (#2593).
    const stopKeepingFieldInView = startKeepingFocusedFieldInView();
    onCleanup(() => {
      stopTracking();
      stopStaleBundleWatch();
      stopKeepingFieldInView();
    });
  });

  // The single owner of document direction/lang, driven by the real i18n locale
  // (RTL for ar/prs/ps). The footer LanguageSelector flips the locale; the
  // shell no longer sets dir itself.
  createEffect(() => {
    document.documentElement.dir = isRtl() ? 'rtl' : 'ltr';
    document.documentElement.lang = locale();
  });

  return (
    // Kobalte's parts (tabs, menus, selects, comboboxes) take their reading
    // direction and their search matching from this provider. Without it they
    // follow the browser's language, so in Arabic, Dari or Pashto on an
    // English browser their arrow keys run against the page's direction.
    <I18nProvider locale={locale()}>
      {/* An error the shell's own boundary can't catch — in the shell itself,
          or outside a store — shows this rather than a white page (#3543,
          OMS-REG-LGN-05.19). Go to Home loads the app's root, which resolves
          the store; the session survives it, so nobody logs in again. The
          global modals stay outside it, so they still show over it. */}
      <ScreenErrorBoundary
        fallback={retry => (
          <div class={styles.page}>
            <div class={styles.card}>
              <Alert severity="error" testId="app-error">
                <strong>{t('error.something-wrong')}</strong>
                <br />
                {t('error.unmapped-body')}
              </Alert>
              <Button data-testid="app-error-retry" onClick={retry}>
                {t('button.try-again')}
              </Button>
              <Button
                variant="ghost"
                data-testid="app-error-home"
                onClick={() => location.assign(documentHref('/'))}
              >
                {t('error.go-to-home')}
              </Button>
            </div>
          </div>
        )}
      >
        <Switch>
          <Match when={phase() === 'loading'}>
            <div class={styles.page}>
              <p>{t('loading')}</p>
            </div>
          </Match>
          {/* Spec S7: the error's description belongs to the global modal, so this
            surface only states that startup failed and offers to re-run it — in
            place, since there is no entered state to preserve with a reload. */}
          <Match when={phase() === 'failed'}>
            <div class={styles.page}>
              <div class={styles.card}>
                <Alert severity="error" testId="startup-failed">
                  {t('error.startup-failed')}
                </Alert>
                <Button
                  data-testid="startup-retry"
                  onClick={() => void runStartup()}
                >
                  {t('button.retry')}
                </Button>
              </div>
            </div>
          </Match>
          <Match when={phase() === 'initialisation'}>
            <InitialisationPage onComplete={() => void runStartup()} />
          </Match>
          <Match when={phase() === 'operational'}>
            <Show when={authUser()} fallback={<LoginPage />}>
              {/* Installed frontend plugins load here (spec/plugins/rules.md §
                lifecycle): a session exists, and nothing operational has
                rendered yet, so a contribution can never pop into an
                already-rendered screen. Store context is deliberately NOT
                waited for — it is a render-time input to each contribution's
                visibility gate. */}
              <PluginGate>
                {/* The one-time import of the React front end's table layouts
                  (#2072) finishes before the first screen renders, so it
                  opens with the imported layouts. Inside the session, and
                  tracking the user, because the re-login modal can sign a
                  different user in without unmounting this: that user's
                  import runs with the screen left in place. */}
                <LegacyTableImportGate>
                  {/* `routerBase` matches Vite's `base` config so the same build
                can be mounted at a non-root path — the deployed /rc/ track,
                and every branch deploy, which build-and-deploy.sh mounts at
                its own BASE_PATH ('/pr-123/'). It is shared with
                storeRelativePath, which has to take the same prefix back OFF
                the location — the router never does that itself (#1141). */}
                  <Router base={routerBase}>
                    {/* Store guard wraps the routed app shell; the shell mounts once and
                  pages swap inside it. One route per nav destination renders its
                  (empty) entry page until a real section is registered above. */}
                    <Route path="/:storeId" component={StoreGuardLayout}>
                      <Route path="/" component={ShellLayout}>
                        {/* Home: the store root IS the landing screen
                      (spec/dashboard S1, spec/navigation § the registry). One
                      screen, one URL — the nav entry, the brand mark and a
                      bare store link all resolve here. */}
                        <Route path="/" component={DashboardPage} />
                        {/* Bookmarks and links made before Home moved off its own
                      segment. Without this the old address falls through to
                      the not-found catch-all below, which is a worse answer
                      than the screen the user asked for. */}
                        <Route
                          /* The shared constant, not a literal: validate.ts
                           * reserves this path against plugin pages through the
                           * same export, so the redirect and the reservation
                           * cannot drift apart.
                           */
                          path={`/${DASHBOARD_LEGACY_PATH}`}
                          component={DashboardRedirect}
                        />
                        {/* Likewise for the dispensing vertical's old segment
                      (issue #551) — both the list and any detail beneath it,
                      and likewise through the reserved constant. */}
                        <Route
                          path={`/${DISPENSING_LEGACY_PATH}/*rest`}
                          component={DispensingRedirect}
                        />
                        <Route
                          path={`/${DISPENSING_LEGACY_PATH}`}
                          component={DispensingRedirect}
                        />
                        {/* The addresses Configure took over (#3326) — each old
                      page, and any record beneath it, lands on its Configure
                      page. Derived from the Configure registry, whose
                      redirect paths sit under CONFIGURE_LEGACY_PATHS, which
                      plugin validation reserves. */}
                        <For each={CONFIGURE_REDIRECTS}>
                          {redirect => (
                            <Route
                              path={[
                                `/${redirect.from}`,
                                `/${redirect.from}/*rest`,
                              ]}
                              component={ConfigureRedirect(redirect.to)}
                            />
                          )}
                        </For>
                        <For each={Object.entries(sectionRoutes)}>
                          {([path, routes]) => (
                            <Route path={`/${path}`}>{routes()}</Route>
                          )}
                        </For>
                        <For
                          each={navDestinations.filter(
                            // Home's route is the `/` above, not a generated
                            // one: its path is '' and would generate a second
                            // `/`.
                            dest =>
                              dest.path !== '' && !sectionRoutes[dest.path]
                          )}
                        >
                          {dest => (
                            <Route
                              path={`/${dest.path}`}
                              component={() => <EntryPage dest={dest} />}
                            />
                          )}
                        </For>
                        {/* Plugin-contributed pages (spec/plugins/rules.md § pages
                      & navigation): one route per page a loaded plugin
                      declares — the set is settled here, since PluginGate has
                      already opened. Each component is the host frame around
                      the plugin's lazy body, and the gates are ShellLayout's
                      reactive routeAccess verdict, exactly as for the routes
                      above. A plugin nav group has no path and no route: an
                      unclaimed prefix falls to the catch-all below. */}
                        <For each={pluginPageRoutes()}>
                          {route => (
                            <Route
                              /*
                               * Exact path AND everything below it: paths
                               * below a page are the page's own to interpret
                               * (sdk-contract § Paths) — a plugin's record
                               * screen at `.../count/item-7` must mount the
                               * page, not fall through to the not-found
                               * catch-all the highlight and tab title already
                               * disown.
                               */
                              path={[`/${route.path}`, `/${route.path}/*`]}
                              component={route.Component}
                            />
                          )}
                        </For>
                        {/* Catch-all inside the shell: an unknown in-store path is
                      the not-found page (no destination), which keeps the app
                      bar — and so the menu — reachable. */}
                        <Route path="*" component={() => <EntryPage />} />
                      </Route>
                    </Route>
                    <Route
                      path="*"
                      component={() => <Navigate href={resolveStorePath} />}
                    />
                  </Router>
                </LegacyTableImportGate>
              </PluginGate>
            </Show>
          </Match>
        </Switch>
      </ScreenErrorBoundary>
      {/* Manual barcode input (spec/settings § Devices — barcode scanner):
          mounted once for the whole app because any screen that scans can
          raise it, and it must sit ABOVE the screen that is scanning (the
          receiving strip, a line editor) without covering what a scan just
          filled in. Renders nothing unless
          the manual source has opened the prompt. */}
      <ManualScanInput />
      {/* The camera scan's UI (platform/barcodeSources/camera.ts): the
          preview is drawn behind the WebView, so this hides the app and is
          all that shows over the camera while a scan runs. */}
      <CameraScanOverlay />
      {/* Outside the operational switch: it is raised by the startup check
          too, before any user is set. */}
      <NoSiteAccessModal />
      {/* Outside the error boundary above, so a session that times out
          while the app-error message shows still asks the user to log in
          again. It draws only for a signed-in user. Above every modal except
          the unexpected-error one (spec S4). */}
      <ReLoginModal />
      {/* On top of everything, including other modals. */}
      <UnexpectedErrorModal />
      <StaleBundleModal />
    </I18nProvider>
  );
};
