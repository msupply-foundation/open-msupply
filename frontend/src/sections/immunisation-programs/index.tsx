import { lazy } from 'solid-js';
import { Route } from '@solidjs/router';

// The immunisation-programs section route tree, mounted under
// /{storeId}/configure/immunisations by configureRoutes.tsx
// (spec/immunisation-programs).
// Two screens: the program list (S1) and a program's detail — its course list
// (S2) — which opens the course editor (S3) in place. Both lazy, so the
// section is its own bundle.
//
// The page's two gates — a central server that shares its central data with
// legacy mSupply, the vaccine module — are Configure's: configurePages.ts
// carries them (`legacyCentral`, `vaccineModule`), so the page is absent from
// the Configure index and palette where either fails, and ConfigureLayout sends
// a direct URL to the first page offered.
// Nothing is gated here: reading needs no permission, and the write permission
// is mirrored on the screen's actions (disabled with the reason), not the route
// (rules § access).
const ProgramsList = lazy(() => import('./ProgramsList'));
const ProgramDetail = lazy(() => import('./ProgramDetail'));

export const immunisationProgramsRoutes = () => (
  <>
    <Route path="/" component={ProgramsList} />
    <Route path="/:programId" component={ProgramDetail} />
  </>
);
