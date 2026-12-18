import { lazy } from 'solid-js';
import { Route } from '@solidjs/router';

/*
 * Configure › Master lists' route tree, mounted at
 * `/configure/master-lists` (configureRoutes.tsx): the list, and a master
 * list's record page beneath it. Each screen is its own lazy chunk.
 */
const MasterListsPage = lazy(() => import('./index'));
const MasterListRecordPage = lazy(() => import('./MasterListRecordPage'));

export const masterListsRoutes = () => (
  <>
    <Route path="/" component={MasterListsPage} />
    <Route path="/:id" component={MasterListRecordPage} />
  </>
);
