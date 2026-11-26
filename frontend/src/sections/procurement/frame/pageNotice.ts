import type { TabKey } from './tenderSteps';

/**
 * The tabs whose body is the shaded page with panels on it (Plan's cards,
 * Summary's): the notice sits on that shade. Every other tab's body is a
 * white table edge to edge, so the notice's row is white too, and the notice
 * reads as part of the page rather than a grey band above it.
 */
const SHADED_TABS: ReadonlySet<TabKey> = new Set(['summary', 'plan']);

export const noticeSurface = (tab: TabKey): 'shaded' | 'white' =>
  SHADED_TABS.has(tab) ? 'shaded' : 'white';
