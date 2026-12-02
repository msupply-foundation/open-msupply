import {
  createUniqueId,
  onCleanup,
  Show,
  type Accessor,
  type JSX,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { usePortalMount } from '../../utils/portalMount';
import { followAnchor, placeAnchored } from '../../utils/anchorPlacement';
import styles from './DisabledReason.module.css';

/*
 * Why a control is disabled, readable without a mouse (ui-standards/controls §
 * blocked affordances; kdd/disabled-reason). A native `title` won't do: a
 * touch screen has no hover, Chromium never shows the title of a `disabled`
 * button even with a mouse, and a disabled button can't take keyboard focus.
 *
 * So a control disabled WITH a reason is not natively disabled. It is marked
 * `aria-disabled`, which looks the same (the button CSS dims both) but keeps it
 * focusable and lets it take a press — and the press, a tap, focus or hover
 * shows the reason in a bubble beside it, instead of acting. The bubble is the
 * control's `aria-describedby`, so a screen reader reads the reason on focus.
 *
 * The host control owns its element and its handlers; this owns the bubble:
 * its id, its open state, and where it sits. The bubble is portaled — into a
 * containing dialog or popover panel when there is one (ui/utils/portalMount),
 * else <body> — so nothing about the control's own box changes: its text
 * content, its siblings, and the styles it would otherwise pass down.
 *
 * It is a `manual` popover, closed by our own outside press and Escape. An
 * `auto` one, shown from <body>, would close every other open popover on the
 * page — so a pointer crossing a blocked button on its way to a colour picker
 * or comment bubble would close the very thing it was reaching for.
 */
export interface DisabledReason {
  /** The reason while the control is disabled with one, else undefined. */
  reason: Accessor<string | undefined>;
  /** The bubble's id, for the control's `aria-describedby`. */
  id: string;
  /** Ref for the element the bubble is placed against. */
  anchor: (el: HTMLElement) => void;
  /** Open the bubble (idempotent: a second call while open does nothing). */
  show: () => void;
  /** Close it after a moment, so the pointer can cross onto the bubble. */
  hide: () => void;
  /** The bubble. Render it once, anywhere inside the control: it portals. */
  Bubble: () => JSX.Element;
}

// Long enough for a pointer to cross the gap from the control to the bubble.
const HIDE_DELAY_MS = 120;

export const createDisabledReason = (
  reason: Accessor<string | undefined>,
  testId: Accessor<string | undefined>
): DisabledReason => {
  const id = createUniqueId();
  const mount = usePortalMount();
  let anchorEl: HTMLElement | undefined;
  let panel: HTMLElement | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  // Undoes what showing set up: anchor tracking and the dismiss listeners.
  let release = () => {};

  const isOpen = () => panel?.matches(':popover-open') === true;
  const place = () => {
    if (!panel || !anchorEl || !isOpen()) return;
    // No box yet: the engine hasn't finished showing it. Retry pre-paint.
    if (!placeAnchored(anchorEl, panel, 'top')) requestAnimationFrame(place);
  };
  const cancelHide = () => {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = undefined;
  };
  const close = () => {
    cancelHide();
    if (isOpen()) panel?.hidePopover();
    release();
  };
  // A press anywhere but the control or the bubble: a tap away on touch.
  const onPointerDown = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (panel?.contains(target) || anchorEl?.contains(target)) return;
    close();
  };
  // Escape closes the bubble only, as the topmost layer: a dialog or panel
  // under it waits for the next Escape.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  const show = () => {
    cancelHide();
    if (!panel || !anchorEl || isOpen()) return;
    panel.showPopover();
    place();
    release();
    const stopFollowing = followAnchor(place);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    release = () => {
      stopFollowing();
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      release = () => {};
    };
  };
  const hide = () => {
    cancelHide();
    hideTimer = setTimeout(close, HIDE_DELAY_MS);
  };
  onCleanup(() => {
    cancelHide();
    release();
  });

  const Bubble = () => (
    <Show when={reason()}>
      {text => {
        onCleanup(() => {
          release();
          panel = undefined;
        });
        return (
          // The portal's own wrapper takes no box (display: contents), so
          // mounted into a dialog it adds nothing to the dialog's layout.
          <Portal mount={mount?.()} ref={el => el.classList.add(styles.portal)}>
            <div
              ref={el => (panel = el)}
              id={id}
              // `manual`: showing it closes no other popover (see above).
              popover="manual"
              role="tooltip"
              class={styles.bubble}
              data-testid={testId() ? `${testId()}-disabled-reason` : undefined}
              onMouseEnter={cancelHide}
              onMouseLeave={hide}
            >
              {text()}
            </div>
          </Portal>
        );
      }}
    </Show>
  );

  return {
    reason,
    id,
    anchor: el => (anchorEl = el),
    show,
    hide,
    Bubble,
  };
};

/** Run a caller's Solid event handler (plain or bound) from our own. */
export const callHandler = <T, E extends Event>(
  handler: JSX.EventHandlerUnion<T, E> | undefined,
  event: E & { currentTarget: T; target: Element }
) => {
  if (typeof handler === 'function') handler(event);
  else if (handler) handler[0](handler[1], event);
};
