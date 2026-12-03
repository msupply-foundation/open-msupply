import type { JSX } from 'solid-js';
import { t } from '../../../intl';
import { MenuLinesIcon } from '../../icons';
import type { RowDrag } from './createRowDrag';
import styles from './RowDragHandle.module.css';

export interface RowDragHandleProps {
  /** The table's drag, from createRowDrag. */
  drag: RowDrag;
  /** The row's key, as its `data-row-key` carries it. */
  rowId: string;
  /** The handle's tooltip; defaults to the host's "drag to reorder". */
  title?: string;
  /** `data-testid` on the handle (locale-stable test hook). */
  testId?: string;
}

/*
 * RowDragHandle — the grip a table row is dragged by (createRowDrag), for a
 * cell of the page's choosing. Pointer-only, as ReorderableList's handle is:
 * decorative, named by `title` for a mouse user and hidden from assistive
 * tech, which moves rows by the page's own keyboard path. A click on it is
 * kept from the row, so pressing the grip never opens the row.
 */
export const RowDragHandle = (props: RowDragHandleProps): JSX.Element => (
  <span
    class={styles.handle}
    title={props.title ?? t('reorder.drag-handle')}
    aria-hidden="true"
    data-testid={props.testId}
    data-disabled={props.drag.disabled() ? '' : undefined}
    onClick={event => event.stopPropagation()}
    onPointerDown={event => props.drag.start(event, props.rowId)}
  >
    <MenuLinesIcon />
  </span>
);
