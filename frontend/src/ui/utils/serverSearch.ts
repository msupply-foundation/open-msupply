/*
 * When typed text becomes a server search — stated once so every search box
 * waits the same (spec/ui-standards/inputs.md › Server-bound input, #3359).
 * Longer than most gaps between letters within a word (about 240 ms on a
 * desktop keyboard, 330 ms on a touch screen), so a word usually sends one
 * search, without results feeling slow to someone who types and stops.
 */

/** Wait after the last keystroke before typed text reaches the server. */
export const SEARCH_DEBOUNCE_MS = 400;
