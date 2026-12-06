import { createSignal } from 'solid-js';
import { createMediaQuery } from '../../utils/createMediaQuery';
import { mediaQuery } from '../../styles/breakpoints';
import { createAction } from '../../utils/keyActions';
import { ALT_M, ALT_SHIFT_M } from '../../utils/shortcuts';

const KEY = 'side-panel-open';

/*
 * Page-level side-panel open state (spec ui-standards/layout.md → page
 * regions): open by default on very wide viewports, closed otherwise; a
 * user's explicit open/close choice wins over the responsive default and
 * persists across reloads. One shared key, not per-user — the state is
 * cosmetic, mirroring the current app's global /detailpanel/open. The page
 * still owns the affordances (the panel's close button, the app bar's More
 * reopen button) — this owns only the boolean.
 *
 * IT ALSO REGISTERS Alt+M / Alt+Shift+M (spec/keyboard KB-R2,
 * OMS-REG-KBD-01.8–.10), and that placement is the whole point. KB-R2 says a
 * generic binding is "gated on the thing it acts on being present, AND ON
 * NOTHING ELSE... A screen offering it and not answering the key is a defect in
 * that screen, not a narrower binding."
 *
 * Every screen with a more-info panel already calls this helper, and it owns the
 * boolean the binding toggles — so "the screen has a more-info panel" IS "this
 * helper was called". A screen cannot acquire a panel without acquiring the
 * bindings, and nobody can gate them on the store's mode or the vertical,
 * because neither is in scope here. That is a structural guarantee where a
 * per-screen `createAction` call would have been a convention to remember.
 *
 * `responsive: false` (D90, outbound shipments) drops BOTH the wide-viewport
 * default and the persisted choice: the panel starts closed at every width and
 * every arrival, opt-in via the app bar's More button, because that screen's
 * lines table is the widest work surface in the app. The bindings stay — which
 * is the point of making this a parameter rather than letting the screen hold
 * its own `createSignal`.
 */
export interface SidePanelOpenOptions {
  /**
   * Whether a very wide viewport opens the panel by default and the user's
   * choice persists across reloads. Default true; `false` is D90's opt-out.
   */
  responsive?: boolean;
  /**
   * While true, this panel's show and hide actions are inert and unlisted,
   * leaving Alt+M / Alt+Shift+M and the palette entries to the other panel on
   * the page. For a screen with two panels in one slot, where one takes the
   * other's place (a tender's log over an Evaluate line page's quote
   * details): the one out of sight steps aside, so the keys act on the panel
   * the user can see and the palette lists each entry once. An accessor.
   */
  disabled?: () => boolean;
}

export const createSidePanelOpen = (
  options?: SidePanelOpenOptions
): [() => boolean, (open: boolean) => void] => {
  const responsive = options?.responsive ?? true;
  const steppedAside = () => options?.disabled?.() === true;

  let stored: boolean | null = null;
  if (responsive) {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw === 'true' || raw === 'false') stored = raw === 'true';
    } catch {
      // Storage unavailable (private mode) — fall through to the responsive
      // default.
    }
  }

  const wide = responsive
    ? createMediaQuery(mediaQuery.sidePanelWide)
    : () => false;
  const [choice, setChoice] = createSignal<boolean | null>(stored);

  const open = () => choice() ?? wide();
  const setOpen = (next: boolean) => {
    setChoice(next);
    if (!responsive) return; // session-only: the choice lasts the visit
    try {
      localStorage.setItem(KEY, String(next));
    } catch {
      // Best effort — the in-session signal still works.
    }
  };

  // Show / hide the panel. Two actions rather than one toggle, because the spec
  // gives them separate bindings and separate palette names ("More info panel:
  // show" / "…: hide") — a user reaching for Alt+M wants it OPEN, not flipped.
  // Each is disabled in the state where it would do nothing, so the palette
  // offers only the one that applies.
  createAction({
    name: 'cmdk.more-info-open',
    shortcut: ALT_M,
    run: () => setOpen(true),
    disabled: () => steppedAside() || open(),
  });
  createAction({
    name: 'cmdk.more-info-close',
    shortcut: ALT_SHIFT_M,
    run: () => setOpen(false),
    disabled: () => steppedAside() || !open(),
  });

  return [open, setOpen];
};
