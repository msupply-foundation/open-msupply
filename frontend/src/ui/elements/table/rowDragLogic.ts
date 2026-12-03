/*
 * The geometry behind createRowDrag — pure, so where a dragged row lands and
 * how far each other row steps aside are tested functions rather than maths
 * inlined in pointer handlers.
 *
 * Every row is measured once, as the drag starts, from the top of what holds
 * the rows; nothing reorders while the drag lasts, so those boxes stay true.
 */

/** A row's place, measured from the top of what holds the rows. */
export interface RowBox {
  top: number;
  height: number;
}

/**
 * Where the dragged row's top may go: from the first row's top down to where
 * its bottom meets the last row's bottom. It stops at the first and last
 * places rather than following the pointer past them.
 */
export const clampDraggedTop = (
  rows: readonly RowBox[],
  index: number,
  wanted: number
): number => {
  const first = rows[0];
  const last = rows[rows.length - 1];
  const dragged = rows[index];
  if (!first || !last || !dragged) return wanted;
  return Math.min(
    Math.max(wanted, first.top),
    last.top + last.height - dragged.height
  );
};

/**
 * The dragged row at `draggedTop`: the place it would land in (its index in
 * the new order, as `reorderBy` takes it) and how far each row is shifted from
 * its own box — the dragged row to where it hangs, each row it has passed by
 * its height the other way, into the space it left.
 */
export const dragLayout = (
  rows: readonly RowBox[],
  index: number,
  draggedTop: number
): { slot: number; shifts: number[] } => {
  const dragged = rows[index];
  if (!dragged) return { slot: index, shifts: rows.map(() => 0) };
  // A row below is passed once the dragged row's bottom edge crosses its
  // middle, and a row above once its top edge does. Held at the last place,
  // its bottom is level with the last row's bottom, past that row's middle
  // whatever the two rows' heights (the table's last row is a hairline
  // shorter than the rest): either end is always reachable, as comparing the
  // two middles doesn't guarantee.
  const middleOf = (row: RowBox) => row.top + row.height / 2;
  const slot =
    rows.slice(0, index).filter(row => middleOf(row) <= draggedTop).length +
    rows
      .slice(index + 1)
      .filter(row => middleOf(row) <= draggedTop + dragged.height).length;
  const shifts = rows.map((row, i) => {
    if (i === index) return draggedTop - row.top;
    const among = i < index ? i : i - 1;
    if (i < index && among >= slot) return dragged.height;
    if (i > index && among < slot) return -dragged.height;
    return 0;
  });
  return { slot, shifts };
};

/** The dragged row's top once it has landed in `slot`. */
export const slotTop = (
  rows: readonly RowBox[],
  index: number,
  slot: number
): number => {
  const others = rows.filter((_, i) => i !== index);
  const start = rows[0]?.top ?? 0;
  return others.slice(0, slot).reduce((top, row) => top + row.height, start);
};
