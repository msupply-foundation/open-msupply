import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRowDrag, type RowDragOptions } from './createRowDrag';

/*
 * createRowDrag over a stand-in table body: rows with fixed boxes, pointer
 * capture and listeners, and no motion (transitions of 0s), so a row put back
 * is at rest at once. The drag's geometry is rowDragLogic's, tested there;
 * these tests are about what a drag ends in: saved, or put back with nothing
 * saved.
 */

type Listener = (event: unknown) => void;

class FakeElement {
  style = { transform: '', transition: '' };
  dataset: Record<string, string> = {};
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  isConnected = true;
  offsetHeight = 0;
  private attributes = new Map<string, string>();
  private listeners = new Map<string, Set<Listener>>();
  private captured = new Set<number>();
  private top: number;
  private height: number;

  constructor(top = 0, height = 0) {
    this.top = top;
    this.height = height;
  }

  getBoundingClientRect() {
    return { top: this.top, height: this.height };
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  // Only the `[attribute]` selectors createRowDrag asks for.
  closest(selector: string): FakeElement | null {
    const name = selector.slice(1, -1);
    if (this.hasAttribute(name)) return this;
    return this.parentElement?.closest(selector) ?? null;
  }
  appendChild(child: FakeElement) {
    child.parentElement = this;
    this.children.push(child);
  }
  setPointerCapture(id: number) {
    this.captured.add(id);
  }
  hasPointerCapture(id: number) {
    return this.captured.has(id);
  }
  releasePointerCapture(id: number) {
    this.captured.delete(id);
  }
  addEventListener(type: string, fn: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners.get(type)?.delete(fn);
  }
  fire(type: string, event: unknown) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(event);
  }
}

const ROW_HEIGHT = 40;
const POINTER = 7;

/** A body of three rows, a, b and c, each with a grip. */
const tableBody = () => {
  const body = new FakeElement(0, ROW_HEIGHT * 3);
  const rows = ['a', 'b', 'c'].map((id, i) => {
    const row = new FakeElement(i * ROW_HEIGHT, ROW_HEIGHT);
    row.setAttribute('data-row-key', id);
    row.appendChild(new FakeElement(i * ROW_HEIGHT, ROW_HEIGHT));
    body.appendChild(row);
    return row;
  });
  return { body, rows };
};

const pointer = (clientY: number, extra: object = {}) => ({
  pointerId: POINTER,
  button: 0,
  clientY,
  preventDefault: () => {},
  ...extra,
});

let dispose: (() => void) | undefined;

const mount = (options: Partial<RowDragOptions> = {}) =>
  createRoot(d => {
    dispose = d;
    return createRowDrag({
      keyAttribute: 'data-row-key',
      onDrop: async () => true,
      ...options,
    });
  });

/** Picks up row a by its grip and drags it to the last place, without letting
 * go. */
const dragFirstToLast = (
  drag: ReturnType<typeof createRowDrag>,
  body: FakeElement,
  rows: FakeElement[]
) => {
  const grip = rows[0]!.children[0]!;
  drag.start(
    pointer(ROW_HEIGHT / 2, { currentTarget: grip }) as unknown as PointerEvent,
    'a'
  );
  body.fire('pointermove', pointer(ROW_HEIGHT / 2 + 2 * ROW_HEIGHT));
};

const atRest = (rows: FakeElement[]) =>
  rows.every(
    row => row.style.transform === '' && row.dataset.dragging === undefined
  );

beforeEach(() => {
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('document', {
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal('getComputedStyle', () => ({ transitionDuration: '0s' }));
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  dispose?.();
  vi.unstubAllGlobals();
});

describe('createRowDrag', () => {
  it('holds a dropped row in its new place while the move saves, and lets go once it is saved', async () => {
    const { body, rows } = tableBody();
    let save: (moved: boolean) => void = () => {};
    const onDrop = vi.fn(
      () => new Promise<boolean>(resolve => (save = resolve))
    );
    const drag = mount({ onDrop });

    dragFirstToLast(drag, body, rows);
    // The rows it passed have made way for it.
    expect(rows.map(row => row.style.transform)).toEqual([
      `translateY(${2 * ROW_HEIGHT}px)`,
      `translateY(${-ROW_HEIGHT}px)`,
      `translateY(${-ROW_HEIGHT}px)`,
    ]);

    body.fire('pointerup', pointer(0));
    expect(onDrop).toHaveBeenCalledOnce();
    expect(onDrop).toHaveBeenCalledWith('a', 2);
    expect(rows[0]!.dataset.dragging).toBe('');
    expect(rows[0]!.style.transform).toBe(`translateY(${2 * ROW_HEIGHT}px)`);
    expect(drag.disabled()).toBe(true);

    save(true);
    await vi.waitFor(() => expect(atRest(rows)).toBe(true));
    expect(drag.disabled()).toBe(false);
  });

  it('slides the row back when the move is not saved', async () => {
    // With motion, so the row is seen easing back rather than let go of where
    // it was dropped, as a saved move's row is.
    vi.stubGlobal('getComputedStyle', () => ({ transitionDuration: '0.12s' }));
    const { body, rows } = tableBody();
    const onDrop = vi.fn(async () => false);
    const drag = mount({ onDrop });

    dragFirstToLast(drag, body, rows);
    body.fire('pointerup', pointer(0));

    expect(onDrop).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(drag.disabled()).toBe(false));
    const [dropped] = rows;
    expect(dropped!.style.transform).toBe('');
    expect(dropped!.style.transition).toMatch(/^transform /);
    // Still lifted until it has come to rest.
    expect(dropped!.dataset.dragging).toBe('');
    for (const row of rows) row.fire('transitionend', {});
    expect(atRest(rows)).toBe(true);
    expect(rows.every(row => row.style.transition === '')).toBe(true);
  });

  it('puts the row back, with nothing saved, when it is disabled mid-drag', () => {
    const { body, rows } = tableBody();
    const onDrop = vi.fn(async () => true);
    const [disabled, setDisabled] = createSignal(false);
    const drag = mount({ onDrop, disabled });

    dragFirstToLast(drag, body, rows);
    setDisabled(true);

    expect(drag.draggingId()).toBeUndefined();
    expect(atRest(rows)).toBe(true);
    // Letting go afterwards drops nothing.
    body.fire('pointerup', pointer(0));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('puts the row back, with nothing saved, when the rows were redrawn under the drag', () => {
    const { body, rows } = tableBody();
    const onDrop = vi.fn(async () => true);
    const drag = mount({ onDrop });

    dragFirstToLast(drag, body, rows);
    // Another save landed and drew the rows afresh: these are gone.
    for (const row of rows) row.isConnected = false;
    body.fire('pointerup', pointer(0));

    expect(onDrop).not.toHaveBeenCalled();
    expect(atRest(rows)).toBe(true);
    expect(drag.draggingId()).toBeUndefined();
  });

  it('starts no drag while disabled', () => {
    const { body, rows } = tableBody();
    const onDrop = vi.fn(async () => true);
    const drag = mount({ onDrop, disabled: () => true });

    dragFirstToLast(drag, body, rows);

    expect(drag.draggingId()).toBeUndefined();
    expect(atRest(rows)).toBe(true);
    body.fire('pointerup', pointer(0));
    expect(onDrop).not.toHaveBeenCalled();
  });
});
