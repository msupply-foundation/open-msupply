/*
 * A count of the saves this tab has made, so an answer remembered from before
 * a save can tell it may be out of date (spec/ui-standards/inputs.md ›
 * Server-bound input: a remembered search answer is forgotten after a save).
 *
 * graphqlFetch counts every mutation twice, when it is sent and when it
 * settles, whatever its outcome. A reader notes the count when it starts a
 * request and trusts the answer only while the count is unchanged: a save sent
 * or finished at any point since then might have changed what the answer says.
 *
 * Top-level rather than in src/api so the shared UI layer (createPaginatedSearch)
 * can read it without importing the data layer.
 */
let writes = 0;

/** How many times a save has been sent or has settled in this tab. */
export const writesSoFar = (): number => writes;

/** Called by graphqlFetch as a mutation is sent and again as it settles. */
export const countWrite = (): void => {
  writes++;
};
