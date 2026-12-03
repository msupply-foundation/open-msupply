/*
 * The scroll a row drag makes near the edge of what scrolls it — shared by
 * ReorderableList and a table's row drag (createRowDrag). The handle holds the
 * touch, so a finger can't scroll the rows itself, and a long list's far end is
 * otherwise out of reach of a drag.
 */

/** The nearest ancestor of `el` that scrolls vertically, or the page. */
export const scrollerOf = (el: HTMLElement): HTMLElement => {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const overflow = getComputedStyle(at).overflowY;
    if (
      (overflow === 'auto' || overflow === 'scroll') &&
      at.scrollHeight > at.clientHeight
    )
      return at;
  }
  return document.scrollingElement as HTMLElement;
};

/**
 * Near the top or bottom edge of whatever scrolls `rows` (a dialog body, the
 * table's own scroll box, or the page), it scrolls, faster the closer the
 * pointer — only toward rows still out of view, and no further than their
 * ends: the scroll is for reaching rows, not for what lies past them. The
 * caller re-places the dragged row on the scroll this causes.
 */
export const createDragAutoScroll = (options: {
  /** The element holding the rows: a list, or a table's body. */
  rows: () => HTMLElement;
  /** The pointer's clientY now. */
  pointerY: () => number;
}) => {
  let frame: number | undefined;

  const step = () => {
    const rows = options.rows();
    const area = scrollerOf(rows);
    const isPage = area === document.scrollingElement;
    const rect = isPage
      ? { top: 0, bottom: window.innerHeight }
      : area.getBoundingClientRect();
    // The edge zone, three lines of text tall, in px from the root size.
    const zone =
      3 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const top = Math.max(rect.top, 0);
    const bottom = Math.min(rect.bottom, window.innerHeight);
    const pointerY = options.pointerY();
    const shown = rows.getBoundingClientRect();
    const by =
      pointerY < top + zone
        ? Math.max(
            -Math.ceil(((top + zone - pointerY) / zone) * 12),
            Math.min(shown.top - top, 0)
          )
        : pointerY > bottom - zone
          ? Math.min(
              Math.ceil(((pointerY - (bottom - zone)) / zone) * 12),
              Math.max(shown.bottom - bottom, 0)
            )
          : 0;
    if (by !== 0) area.scrollBy(0, by);
    frame = requestAnimationFrame(step);
  };

  return {
    start: () => {
      if (frame === undefined) frame = requestAnimationFrame(step);
    },
    stop: () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    },
  };
};
