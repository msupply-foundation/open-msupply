import {
  createEffect,
  createSignal,
  onCleanup,
  untrack,
  type Accessor,
} from 'solid-js';
import { createDragAutoScroll } from '../inputs/dragAutoScroll';
import {
  clampDraggedTop,
  dragLayout,
  slotTop,
  type RowBox,
} from './rowDragLogic';

export interface RowDragOptions {
  /**
   * The attribute naming each row's key: `data-row-key` on a DataTable's
   * rows. The rows are the dragged row's siblings that carry it.
   */
  keyAttribute: string;
  /**
   * Saves the move: the dragged row's key and its index in the new order of
   * the rows shown. Resolves true once the rows are drawn in that order, false
   * when the move didn't happen, and the rows slide back.
   */
  onDrop: (id: string, index: number) => Promise<boolean>;
  /**
   * While true, no drag starts, and one in progress ends with the row put
   * back — another save of the rows' order (a Move up) has started, and will
   * redraw the rows the drag measured.
   */
  disabled?: () => boolean;
}

export interface RowDrag {
  /** The key of the row in hand, from press to release. */
  draggingId: Accessor<string | undefined>;
  /**
   * While no drag can start: a dropped row's move is being saved, or the
   * caller's `disabled` is true.
   */
  disabled: Accessor<boolean>;
  /** The handle's pointerdown: picks up the row the handle is in. */
  start: (event: PointerEvent, id: string) => void;
}

/*
 * createRowDrag — dragging a row of a table by a handle in one of its cells,
 * the way ReorderableList drags its rows: on pointer events, so a press drags
 * at once by mouse or finger, the row in hand following the pointer while the
 * rows it passes slide out of its way, and the far end of a long table in
 * reach by scrolling near the edge. Pointer-only: a surface using it keeps a
 * keyboard way to move rows of its own (a table's Move up / Move down).
 *
 * Unlike ReorderableList, which commits every row crossed, the order here is
 * drawn, not committed, until the release: a row's place is a save (a tender
 * line's number), so one release is one save. The rows hold where they were
 * dropped until the save has redrawn them in the new order, then let go of
 * their offsets with no movement; a move that fails slides them back.
 *
 * The rows are measured once, as the drag starts, so a drag whose rows are
 * redrawn under it (another save landing) is put back rather than dropped:
 * where it would land was worked out from rows no longer on screen.
 *
 * The dragged row and the rows' container carry `data-dragging` while it
 * lasts, for the table's styles; the row keeps it until it has settled. Escape
 * puts the row back where it was.
 */
export const createRowDrag = (options: RowDragOptions): RowDrag => {
  const [draggingId, setDraggingId] = createSignal<string>();
  const [saving, setSaving] = createSignal(false);

  // The drag in progress: the rows' container, each row with the box it had
  // as the drag started, and which of them is in hand.
  let container: HTMLElement | undefined;
  let rows: { id: string; el: HTMLElement }[] = [];
  let boxes: RowBox[] = [];
  let index = 0;
  let pointerId: number | undefined;
  // How far below the dragged row's top it was picked up, so it hangs from
  // the pointer at that point rather than jumping to it.
  let grabOffset = 0;
  let pointerY = 0;
  let slot = 0;

  const EASE = 'var(--motion-fast) ease';

  const noMotion = (el: HTMLElement) =>
    getComputedStyle(el)
      .transitionDuration.split(',')
      .every(d => parseFloat(d) === 0);

  // Animate a row's offset back to nothing, then clear the inline transition
  // and, on the dragged row, its lift. Under reduced motion --motion-fast is
  // 0s and no transitionend fires, nor does it on a row already at rest, so
  // those are cleared at once.
  const settle = (el: HTMLElement) => {
    const moving = el.style.transform !== '';
    el.style.transition = `transform ${EASE}`;
    el.style.transform = '';
    const clear = () => {
      el.style.transition = '';
      delete el.dataset.dragging;
    };
    if (!moving || noMotion(el)) clear();
    else el.addEventListener('transitionend', clear, { once: true });
  };

  const containerTop = () => container!.getBoundingClientRect().top;

  // Hang the dragged row from the pointer, and step the rows it has passed
  // aside: on every pointer move, and on every scroll while it drags.
  const place = () => {
    if (!container) return;
    const top = clampDraggedTop(
      boxes,
      index,
      pointerY - grabOffset - containerTop()
    );
    const layout = dragLayout(boxes, index, top);
    slot = layout.slot;
    rows.forEach((row, i) => {
      const by = layout.shifts[i] ?? 0;
      if (i !== index) row.el.style.transition = `transform ${EASE}`;
      row.el.style.transform = by === 0 ? '' : `translateY(${by}px)`;
    });
  };

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    pointerY = event.clientY;
    place();
  };

  const autoScroll = createDragAutoScroll({
    rows: () => container!,
    pointerY: () => pointerY,
  });

  // Ends the gesture, leaving the rows where they are drawn and the dragged
  // row lifted. What becomes of them is the caller's: dropped, or put back.
  const release = () => {
    if (!container) return;
    if (pointerId !== undefined && container.hasPointerCapture(pointerId))
      container.releasePointerCapture(pointerId);
    container.removeEventListener('pointermove', onMove);
    container.removeEventListener('pointerup', onUp);
    container.removeEventListener('pointercancel', onCancel);
    container.removeEventListener('lostpointercapture', onCancel);
    document.removeEventListener('scroll', place, true);
    document.removeEventListener('keydown', onKey, true);
    autoScroll.stop();
    pointerId = undefined;
    delete container.dataset.dragging;
    setDraggingId(undefined);
  };

  const forget = () => {
    container = undefined;
    rows = [];
  };

  const putBack = () => {
    for (const row of rows) settle(row.el);
    forget();
  };

  // Whether the rows measured as the drag started are still the ones drawn.
  const rowsDrawn = () => rows.every(row => row.el.isConnected);

  const drop = async () => {
    const dropped = rows[index];
    const from = index;
    const to = slot;
    release();
    if (!dropped || to === from || !rowsDrawn()) return putBack();
    // Into its place, still lifted, while the move is saved.
    const held = rows;
    dropped.el.style.transition = `transform ${EASE}`;
    dropped.el.style.transform = `translateY(${slotTop(boxes, from, to) - boxes[from]!.top}px)`;
    setSaving(true);
    const moved = await options.onDrop(dropped.id, to).catch(() => false);
    setSaving(false);
    if (!moved) return putBack();
    // Drawn in the new order now, so the offsets go with no movement.
    for (const row of held) {
      row.el.style.transition = 'none';
      row.el.style.transform = '';
      delete row.el.dataset.dragging;
    }
    void held[0]?.el.offsetHeight;
    for (const row of held) row.el.style.transition = '';
    forget();
  };

  function onUp(event: PointerEvent) {
    if (event.pointerId === pointerId) void drop();
  }

  // A cancelled pointer (the browser took the touch) puts the row back, as
  // Escape does: only a release the user made moves it.
  function onCancel(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    release();
    putBack();
  }

  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    release();
    putBack();
  }

  const disabled = () => saving() || (options.disabled?.() ?? false);

  const start = (event: PointerEvent, id: string) => {
    if (container || disabled()) return;
    // Primary button only; a touch or pen press reports button 0 too.
    if (event.button !== 0) return;
    const handle = event.currentTarget as HTMLElement;
    const row = handle.closest<HTMLElement>(`[${options.keyAttribute}]`);
    const parent = row?.parentElement;
    if (!row || !parent) return;
    // No text selection, and no focus change, from the press.
    event.preventDefault();
    container = parent;
    rows = Array.from(parent.children)
      .filter(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && el.hasAttribute(options.keyAttribute)
      )
      .map(el => ({ id: el.getAttribute(options.keyAttribute)!, el }));
    index = rows.findIndex(other => other.el === row);
    const top = containerTop();
    boxes = rows.map(other => {
      const box = other.el.getBoundingClientRect();
      return { top: box.top - top, height: box.height };
    });
    slot = index;
    grabOffset = event.clientY - row.getBoundingClientRect().top;
    pointerY = event.clientY;
    pointerId = event.pointerId;
    // The container holds the pointer: the handle is inside a row that moves.
    container.setPointerCapture(event.pointerId);
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerup', onUp);
    container.addEventListener('pointercancel', onCancel);
    container.addEventListener('lostpointercapture', onCancel);
    // Capture phase: a scroll doesn't bubble, and the scroller may be any
    // ancestor, the table's own scroll box or the page.
    document.addEventListener('scroll', place, true);
    document.addEventListener('keydown', onKey, true);
    container.dataset.dragging = '';
    row.dataset.dragging = '';
    setDraggingId(id);
    autoScroll.start();
    place();
  };

  // Disabled mid-drag — another save of the order started: the drag ends
  // with the row put back, so nothing is dropped on rows about to be redrawn.
  createEffect(() => {
    if (options.disabled?.() && untrack(draggingId) !== undefined)
      untrack(() => {
        release();
        putBack();
      });
  });

  onCleanup(() => {
    release();
    forget();
  });

  return { draggingId, disabled, start };
};
