import { afterEach, describe, expect, it } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import {
  actionName,
  registeredActions,
  resolveShortcut,
} from '../../utils/keyActions';
import { createSidePanelOpen } from './createSidePanelOpen';

// Two panels in one slot, one taking the other's place: a tender's log over
// an Evaluate line page's quote details. The panel out of sight steps aside
// (`disabled`), so Alt+M / Alt+Shift+M act on the panel the user can see and
// the palette lists each entry once (spec/keyboard KB-R2).

const press = (shift: boolean): KeyboardEvent =>
  ({
    code: 'KeyM',
    key: '',
    altKey: true,
    ctrlKey: false,
    shiftKey: shift,
    metaKey: false,
  }) as KeyboardEvent;
const altM = () => resolveShortcut(press(false));
const altShiftM = () => resolveShortcut(press(true));

/** The palette's entries: the listed actions that aren't disabled. */
const listed = () =>
  registeredActions()
    .filter(action => action.disabled?.() !== true)
    .map(actionName);

afterEach(() => {
  for (const action of registeredActions()) action.dispose();
});

/**
 * The tender page's log (registered first) and the line page's quote panel
 * (registered after it, so it would win), wired as TenderPage and
 * EvaluateLine wire them.
 */
const twoPanels = () => {
  const [logOpen, setLogOpen] = createSidePanelOpen({
    responsive: false,
    // The line page is open: the log steps aside unless it is showing.
    disabled: () => !logOpen(),
  });
  const [quoteOpen, setQuoteOpen] = createSidePanelOpen({
    responsive: false,
    disabled: logOpen,
  });
  return { logOpen, setLogOpen, quoteOpen, setQuoteOpen };
};

describe('createSidePanelOpen with two panels in one slot', () => {
  it('lets Alt+Shift+M close the log on the first press, not the hidden panel behind it', () =>
    createRoot(dispose => {
      const panels = twoPanels();
      panels.setQuoteOpen(true);
      panels.setLogOpen(true);

      altShiftM()?.run();
      expect(panels.logOpen()).toBe(false);
      expect(panels.quoteOpen()).toBe(true);
      dispose();
    }));

  it("doesn't let Alt+M open the panel hidden behind the log", () =>
    createRoot(dispose => {
      const panels = twoPanels();
      panels.setLogOpen(true);

      expect(altM()).toBeUndefined();
      expect(panels.quoteOpen()).toBe(false);
      dispose();
    }));

  it('lists each palette entry once, whichever panel shows', () =>
    createRoot(dispose => {
      const panels = twoPanels();
      const once = () => {
        const names = listed();
        expect(new Set(names).size).toBe(names.length);
      };
      once();
      panels.setQuoteOpen(true);
      once();
      panels.setLogOpen(true);
      once();
      expect(listed()).toHaveLength(1);
      dispose();
    }));

  it('answers both keys as usual with nothing disabling it', () =>
    createRoot(dispose => {
      const [open] = createSidePanelOpen({ responsive: false });
      altM()?.run();
      expect(open()).toBe(true);
      altShiftM()?.run();
      expect(open()).toBe(false);
      dispose();
    }));

  it('follows its disabled accessor as it changes', () =>
    createRoot(dispose => {
      const [off, setOff] = createSignal(true);
      const [open] = createSidePanelOpen({ responsive: false, disabled: off });
      expect(altM()).toBeUndefined();
      setOff(false);
      altM()?.run();
      expect(open()).toBe(true);
      dispose();
    }));
});
