import { createSignal } from 'solid-js';
import { moveMax, moveStart, moveToValid, type TenderLine } from './itemsList';

// The Move and Delete windows' state (spec/procurement/items ui-surface I1):
// what each holds while open, and what its two buttons do. The windows render
// it; it is kept here so the behaviour can be tested without a DOM.

export interface MoveWindowOptions {
  /** The lines to move, as they were when the window opened. */
  lines: readonly TenderLine[];
  /** The tender's number of lines. */
  lineCount: number;
  /** Moves the lines; resolves to the server's refusal, or undefined. */
  onMove: (lineNumber: number) => Promise<string | undefined>;
  onClose: () => void;
}

/**
 * The Move window: To line starts on the first line's number and must be from
 * 1 to the highest the lines fit at. Move applies at once and closes the
 * window; a refusal keeps it open with the reason. Cancel moves nothing.
 */
export const createMoveWindow = (options: MoveWindowOptions) => {
  const max = moveMax(options.lineCount, options.lines.length);
  const [to, setTo] = createSignal<number | undefined>(
    moveStart(options.lines)
  );
  const [busy, setBusy] = createSignal(false);
  const [refusal, setRefusal] = createSignal<string>();

  const canMove = () => moveToValid(to(), max);

  const move = async () => {
    const lineNumber = to();
    if (busy() || lineNumber === undefined || !canMove()) return;
    setBusy(true);
    setRefusal(undefined);
    const refused = await options.onMove(lineNumber);
    setBusy(false);
    if (refused) setRefusal(refused);
    else options.onClose();
  };

  return {
    max,
    to,
    setTo,
    busy,
    refusal,
    canMove,
    move,
    cancel: options.onClose,
  };
};

export interface DeleteWindowOptions {
  /** Deletes the lines; resolves to the server's refusals, empty once done. */
  onDelete: () => Promise<string[]>;
  onClose: () => void;
}

/**
 * The Delete window: Delete deletes the lines and closes the window, or keeps
 * it open with the server's refusals. Cancel deletes nothing.
 */
export const createDeleteWindow = (options: DeleteWindowOptions) => {
  const [busy, setBusy] = createSignal(false);
  const [refusals, setRefusals] = createSignal<string[]>([]);

  const remove = async () => {
    if (busy()) return;
    setBusy(true);
    setRefusals([]);
    const refused = await options.onDelete();
    setBusy(false);
    if (refused.length > 0) setRefusals(refused);
    else options.onClose();
  };

  return { busy, refusals, remove, cancel: options.onClose };
};
