// Relative, not `@/`: plugin builds compile this file and have no alias.
import { writesSoFar } from '../../writeCount';

/*
 * When typed text becomes a server search — stated once so every search box
 * behaves the same (spec/ui-standards/inputs.md › Server-bound input, #3359).
 * The figures come from how CIV's users type: many pause longer than a short
 * wait between letters, and many are on slow connections, where every search
 * they didn't need is a round trip they wait for.
 */

/** Wait after the last keystroke before typed text reaches the server. */
export const SEARCH_DEBOUNCE_MS = 500;

/**
 * Fewest characters, ignoring spaces at either end, that typed text needs
 * before it is searched for on the server. One letter matches too much to
 * narrow anything, so it isn't worth a round trip.
 */
export const SEARCH_MIN_CHARS = 2;

/** How long a search box reuses its answer to text it has already searched. */
export const SEARCH_REUSE_MS = 60_000;

/**
 * Text that has been typed but is too short to search for: not blank (blank
 * means "everything", which is a search), and shorter than SEARCH_MIN_CHARS.
 */
export const tooShortToSearch = (text: string): boolean => {
  const length = text.trim().length;
  return length > 0 && length < SEARCH_MIN_CHARS;
};

/**
 * Whether an answer asked for at `at` (Date.now()), when writesSoFar() was
 * `writes`, can still be shown without asking again: under SEARCH_REUSE_MS old,
 * and no save sent or settled since.
 */
export const stillCurrent = (at: number, writes: number): boolean =>
  Date.now() - at <= SEARCH_REUSE_MS && writes === writesSoFar();

/**
 * Answers a search box has had, by what was asked (the text and anything else
 * the request read), reused for SEARCH_REUSE_MS. An answer is forgotten once a
 * save has been sent or has settled since its request started
 * (src/writeCount.ts): the save may have changed what it says. Owned by the
 * search box, so its answers go when the box goes (and so at logout).
 *
 * Only an exact repeat is reused. Narrowing an earlier answer in the browser
 * can disagree with the server's matching (case beyond English letters, how
 * the server reads `%` and `_`) and with current stock, so it is never treated
 * as an answer.
 */
export const createAnswerMemory = <T>() => {
  const held = new Map<string, { answer: T; at: number; writes: number }>();
  const current = (asked: string) => {
    const entry = held.get(asked);
    if (!entry) return undefined;
    if (!stillCurrent(entry.at, entry.writes)) {
      held.delete(asked);
      return undefined;
    }
    return entry;
  };
  return {
    /** The answer to `asked`, if one is held and still current. */
    recall: (asked: string): T | undefined => current(asked)?.answer,
    /** When the answer `recall` would give was asked for (Date.now()). */
    answeredAt: (asked: string): number | undefined => current(asked)?.at,
    /**
     * Keep `answer` for `asked`. `writesAtStart` is writesSoFar() as the
     * request was sent: an answer a save overlapped isn't kept.
     */
    keep: (asked: string, answer: T, writesAtStart: number): void => {
      if (writesAtStart !== writesSoFar()) return;
      const now = Date.now();
      for (const [key, entry] of held) {
        if (now - entry.at > SEARCH_REUSE_MS) held.delete(key);
      }
      held.set(asked, { answer, at: now, writes: writesAtStart });
    },
  };
};
