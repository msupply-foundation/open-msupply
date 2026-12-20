import { centralDataEditReason } from '@/store/storeContext';

// The server checks every campaign write against all the user's stores (it
// passes no store), so the permission counts wherever the user holds it
// (spec/campaigns/rules.md).

/** Why the user can't create, save or delete an activity, or undefined when
 *  they can. */
export const campaignEditReason = (): string | undefined =>
  centralDataEditReason('any-store');
