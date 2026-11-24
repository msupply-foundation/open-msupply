/*
 * Whether a <Dialog> closes ITSELF on an Escape keydown, once the event has
 * run its course.
 *
 * Normally the UA closes a modal on Escape through its close request (the
 * `cancel` event). Chrome withholds that from a modal opened without a user
 * gesture — one shown once a fetch lands, like the item-variant prompt after an
 * item pick — grouping it with the dialog beneath, so Escape closes neither.
 * Dialog then closes it, but only where the UA's close would have:
 *
 *  - never a blocking dialog (`dismissable={false}`), nor mid-IME-composition;
 *  - never when something inside claimed the key — an open picker closing its
 *    list calls preventDefault, and the dialog must stay open;
 *  - only while it is still open, both as an element (the UA didn't close it)
 *    and to its owner (the owner hasn't closed it some other way).
 */
export interface EscapeState {
  dismissable: boolean | undefined;
  composing: boolean;
  claimed: boolean;
  elementOpen: boolean;
  ownerOpen: boolean;
}

export const escapeClosesDialog = (state: EscapeState): boolean =>
  state.dismissable !== false &&
  !state.composing &&
  !state.claimed &&
  state.elementOpen &&
  state.ownerOpen;
