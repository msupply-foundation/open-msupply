import { For, lazy } from 'solid-js';
import type { Component } from 'solid-js';
import { Navigate, Route, useLocation, useParams } from '@solidjs/router';
import { EntryPage } from '@/nav/EntryPage';
import { configureHref } from '@/nav/legacyPaths';
import { storePath } from '@/nav/storeRelativePath';
import { CONFIGURE_PAGES, offeredPages } from './configurePages';
import { PAGE_ROUTES } from './configureRoutes';

// The Configure area's route tree (#3326), mounted at /{storeId}/configure by
// App.tsx: the frame with the index, and inside it one route tree per page of
// the registry (configurePages.ts) at /configure/<slug>.
const ConfigureLayout = lazy(() => import('./ConfigureLayout'));

/** `/configure` itself opens the first page this user is offered. */
const ConfigureHome: Component = () => {
  const params = useParams<{ storeId: string }>();
  const first = offeredPages()[0];
  return (
    <Navigate
      href={storePath(params.storeId, first ? `configure/${first.slug}` : '')}
    />
  );
};

export const configureRoutes = () => (
  <Route path="/" component={ConfigureLayout}>
    <Route path="/" component={ConfigureHome} />
    <For each={CONFIGURE_PAGES}>
      {page => <Route path={`/${page.slug}`}>{PAGE_ROUTES[page.slug]()}</Route>}
    </For>
    <Route path="*" component={() => <EntryPage />} />
  </Route>
);

/**
 * An old address (Settings, Manage › …, Programs › Immunisations) answered
 * with its Configure page: `target` is the path under `configure/`, and
 * whatever followed the old path (a record id) and the query ride along, so a
 * bookmark of a record or of a filtered list still lands on it.
 */
export const ConfigureRedirect = (target: string): Component => {
  const Redirect: Component = () => {
    const params = useParams();
    const location = useLocation();
    return (
      <Navigate
        href={configureHref(
          params['storeId'] ?? '',
          target,
          params['rest'],
          location
        )}
      />
    );
  };
  return Redirect;
};
