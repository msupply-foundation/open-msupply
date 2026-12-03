// Placing a native popover against the element it belongs to. CSS anchor
// positioning is too newly Baseline to rely on (Firefox 147 / Safari 26), so
// the geometry is measured here: flip on the main axis, clamp on the cross
// axis. Shared by Popover and a disabled control's reason bubble
// (ui/elements/buttons/DisabledReason), so the two can't drift apart.

export type PopoverPlacement =
  'bottom' | 'bottom-start' | 'bottom-end' | 'top' | 'top-start' | 'top-end';

/* Gap between anchor and panel, and the viewport edge the panel never
   crosses. Pixel values because this is measured geometry (like the tab
   underline), not layout spacing. */
const GAP = 4;
const EDGE = 8;

/**
 * Set the open `panel`'s top/left beside `anchor`. Returns false when the panel
 * has no box yet (the engine hasn't finished displaying it — the exact
 * interleaving varies), for the caller to retry pre-paint.
 */
export const placeAnchored = (
  anchor: HTMLElement,
  panel: HTMLElement,
  placement: PopoverPlacement
): boolean => {
  if (panel.offsetHeight === 0) return false;
  const t = anchor.getBoundingClientRect();
  // Layout size, not getBoundingClientRect — the entry animation's scale()
  // shrinks the rect while it plays, which would mis-place by a few px.
  const p = { width: panel.offsetWidth, height: panel.offsetHeight };
  const [side = 'bottom', align = 'center'] = placement.split('-');

  // Logical → physical alignment against the anchor's writing direction.
  const rtl = getComputedStyle(anchor).direction === 'rtl';
  const alignLeft = align === 'center' ? null : (align === 'start') !== rtl;
  let left =
    alignLeft === null
      ? t.left + t.width / 2 - p.width / 2
      : alignLeft
        ? t.left
        : t.right - p.width;
  left = Math.max(EDGE, Math.min(left, window.innerWidth - p.width - EDGE));

  const below = t.bottom + GAP;
  const above = t.top - p.height - GAP;
  let top = side === 'top' ? above : below;
  // Flip rather than overflow — only when the other side actually fits.
  if (
    side === 'bottom' &&
    below + p.height > window.innerHeight - EDGE &&
    above >= EDGE
  )
    top = above;
  else if (
    side === 'top' &&
    above < EDGE &&
    below + p.height <= window.innerHeight - EDGE
  )
    top = below;

  // Final cross-viewport clamp: a panel too tall for either side (CSS caps
  // its height at 100dvh - 2*EDGE, then it scrolls) would still be placed
  // off the bottom/top edge by the below/above math above. Pin it inside the
  // viewport so every row is reachable. max() beats min() when the panel is
  // exactly viewport-tall, keeping the top edge visible.
  top = Math.max(EDGE, Math.min(top, window.innerHeight - p.height - EDGE));

  panel.style.top = `${Math.round(top)}px`;
  panel.style.left = `${Math.round(left)}px`;
  return true;
};

/**
 * Re-run `place` while the panel is open: on the scroll of any ancestor and on
 * resize, throttled to one run per frame. Returns the function that stops it.
 */
export const followAnchor = (place: () => void): (() => void) => {
  let raf = 0;
  const replace = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      place();
    });
  };
  window.addEventListener('scroll', replace, { capture: true, passive: true });
  window.addEventListener('resize', replace);
  return () => {
    window.removeEventListener('scroll', replace, true);
    window.removeEventListener('resize', replace);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
};
