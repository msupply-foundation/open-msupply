import { centralDataEditReason } from '@/store/storeContext';

// Which store's permissions each vaccine course write is checked in, as the
// server checks it (spec/immunisation-programs/rules.md): creating and saving
// a course in the store the user is logged into; deleting one across all the
// user's stores (the server passes no store).

/** Why the user can't create or save a course, or undefined when they can. */
export const courseEditReason = (): string | undefined =>
  centralDataEditReason('entered-store');

/** Why the user can't delete a course, or undefined when they can. */
export const courseDeleteReason = (): string | undefined =>
  centralDataEditReason('any-store');
