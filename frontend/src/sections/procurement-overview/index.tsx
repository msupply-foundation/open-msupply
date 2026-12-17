import { lazy } from 'solid-js';
import { Route } from '@solidjs/router';

// The tenders list route tree (spec/procurement/overview), mounted by App.tsx
// under /{storeId}/replenishment/procurement. The destination is gated by the
// navigation registry (central server, "view tenders" permission). The tender
// page itself, at /:id, is the core section's route.
const TendersList = lazy(() => import('./list/TendersList'));

export const procurementOverviewRoutes = () => (
  <Route path="/" component={TendersList} />
);
