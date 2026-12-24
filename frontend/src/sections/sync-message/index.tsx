import { lazy, Show } from 'solid-js';
import { Navigate, Route, useParams } from '@solidjs/router';
import type { RouteSectionProps } from '@solidjs/router';
import { isCentralServer } from '@/api/serverInfo';
import { hasPermission } from '@/store/storeContext';
import { canReachRegister } from './reach';

// The sync-message section route tree, mounted under
// /{storeId}/configure/sync-message by configureRoutes.tsx. ONE routed
// surface — the register (spec/sync-message S1); authoring (S2) and inspecting
// (S3) are modals over it, so a message has no route of its own. Lazy so the
// section is its own bundle.
const SyncMessagesList = lazy(() => import('./list/SyncMessagesList'));

/*
 * Central-server + server-admin gate (rules § reach and visibility,
 * OMS-REG-MNG-05.1). Configure asks for the same two things first
 * (configurePages.ts, `centralAdmin`): it leaves the page off its menu and
 * sends its address to Preferences. So this one is a second check, for the
 * case where the page is ever mounted without Configure's. It renders under
 * StoreGuardLayout, which withholds its children until the store context has
 * loaded, so the permission is settled here.
 */
const CentralAdminOnly = (props: RouteSectionProps) => {
  const params = useParams<{ storeId: string }>();
  return (
    <Show
      when={canReachRegister(isCentralServer(), hasPermission('SERVER_ADMIN'))}
      fallback={<Navigate href={`/${params.storeId}`} />}
    >
      {props.children}
    </Show>
  );
};

export const syncMessageRoutes = () => (
  <Route path="/" component={CentralAdminOnly}>
    <Route path="/" component={SyncMessagesList} />
  </Route>
);
