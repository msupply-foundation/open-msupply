import { lazy } from 'solid-js';
import { Route } from '@solidjs/router';

/*
 * Configure › Customers & suppliers' route tree, mounted at
 * `/configure/customers-suppliers` (configureRoutes.tsx): the list, and a
 * name's record page beneath it. Each screen is its own lazy chunk.
 */
const CustomersSuppliersPage = lazy(() => import('./index'));
const NameRecordPage = lazy(() => import('./NameRecordPage'));

export const customersSuppliersRoutes = () => (
  <>
    <Route path="/" component={CustomersSuppliersPage} />
    <Route path="/:id" component={NameRecordPage} />
  </>
);
