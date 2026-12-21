/*
 * When typed text becomes a server search — stated once so every search box
 * waits the same (spec/ui-standards/inputs.md › Server-bound input, #3359).
 * Many of CIV's users pause longer than a short wait between letters, so a
 * shorter wait sends a search for nearly every letter they type.
 */

/** Wait after the last keystroke before typed text reaches the server. */
export const SEARCH_DEBOUNCE_MS = 500;
