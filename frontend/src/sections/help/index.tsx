import { lazy, Show } from 'solid-js';
import { Navigate, Route, useParams } from '@solidjs/router';
import type { RouteSectionProps } from '@solidjs/router';
import { isCentralServer } from '../../api/serverInfo';
import { hasPermission } from '../../store/storeContext';

// Help vertical routes (spec/help). S1 (the Help page) at the sidebar's Help
// entry — universal, every signed-in user. The central-only help-document
// management screen (S2/S3) is a Configure page, 'configure/help-documents',
// mounted by configureRoutes.tsx and gated by its configurePages entry.
const HelpPage = lazy(() => import('./HelpPage'));
const HelpDocumentsManagement = lazy(() => import('./HelpDocumentsManagement'));

export const helpRoutes = () => <Route path="/" component={HelpPage} />;

// Central-server + server-admin gate (spec/help S2, OMS-REG-HLP-01.28),
// mirroring patients' DispensaryOnly. ConfigureLayout checks the same gate
// first: it hides the page from the index and sends its address to the first
// Configure page offered (OMS-REG-HLP-01.39), so this is a second guard on the
// screen itself. It renders under StoreGuardLayout, which withholds its
// children until the store context has loaded, so the permission is settled
// here (and the server rejects the screen's mutations regardless).
const CentralAdminOnly = (props: RouteSectionProps) => {
  const params = useParams<{ storeId: string }>();
  return (
    <Show
      when={isCentralServer() && hasPermission('SERVER_ADMIN')}
      fallback={<Navigate href={`/${params.storeId}`} />}
    >
      {props.children}
    </Show>
  );
};

export const helpDocumentsRoutes = () => (
  <Route path="/" component={CentralAdminOnly}>
    <Route path="/" component={HelpDocumentsManagement} />
  </Route>
);
