import type { VisitChargesDefinition, VisitChargesRender } from './types';

/*
 * The visit-charges slot's helper (spec/plugins sdk-contract § the
 * visit-charges slot): takes a contribution written against the plugin's own
 * data and state types and returns it as the slot takes it, as the form
 * slots' helpers do. Pure: it returns its argument; the host keeps the state
 * it gets from `initialState` and hands back only that.
 */
export const visitCharges = <D, S>(
  definition: VisitChargesDefinition<D, S>
): VisitChargesRender => definition as unknown as VisitChargesRender;
