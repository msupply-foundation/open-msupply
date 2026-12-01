import { lazy } from 'solid-js';
import { Route } from '@solidjs/router';

// The procurement core's route tree, mounted by App.tsx under
// /{storeId}/replenishment/procurement. The tender page (spec/procurement
// ui-surface S1) is reached from the tenders list's row click; its open tab
// rides the `?tab=` search param. Lazy, so the page is its own bundle.
const TenderPage = lazy(() => import('./frame/TenderPage'));

export const procurementRoutes = () => (
  <Route path="/:id" component={TenderPage} />
);
