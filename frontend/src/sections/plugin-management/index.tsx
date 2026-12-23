import { lazy } from 'solid-js';
import { Route } from '@solidjs/router';

// Configure › Plugins (spec/plugin-management), mounted under
// /{storeId}/configure/plugins by configureRoutes.tsx. One screen; its dialogs open over it.
// Lazy, so the section is its own bundle.
const PluginsList = lazy(() => import('./PluginsList'));

export const pluginManagementRoutes = () => (
  <Route path="/" component={PluginsList} />
);
