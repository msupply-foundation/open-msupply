import { createSignal } from 'solid-js';
import { moveMax, moveStart, moveToValid, type TenderLine } from './itemsList';

// The Move and Delete windows' state (spec/procurement/items ui-surface I1):
// what each holds while open, and what its two buttons do. The windows render
// it; it is kept here so the behaviour can be tested without a DOM.

/**
 * What a window's action came to: `done`, `refused` by the server with its
 * reason(s), or `failed`, when the request did not go through (an unexpected
 * error, which the error modal reports, or a change still being saved). A
 * failed action leaves the window open with what was typed in it
 * (spec/startup/rules.md § Unexpected API errors).
 */
export type WindowOutcome<Refusal> =
  { kind: 'done' } | { kind: 'refused'; refusal: Refusal } | { kind: 'failed' };

/** Whether the action was kept: what the tender header's save status counts. */
export const isDone = (outcome: WindowOutcome<unknown>): boolean =>
  outcome.kind === 'done';

export interface MoveWindowOptions {
  /** The lines to move, as they were when the window opened. */
  lines: readonly TenderLine[];
  /** The tender's number of lines. */
  lineCount: number;
  /** Moves the lines; resolves to how the move went. */
  onMove: (lineNumber: number) => Promise<WindowOutcome<string>>;
  onClose: () => void;
}

/**
 * The Move window: To line starts on the first line's number and must be from
 * 1 to the highest the lines fit at. Move applies at once and closes the
 * window; a refusal keeps it open with the reason, and a failed request keeps
 * it open as it was. Cancel moves nothing.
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
    const outcome = await options.onMove(lineNumber);
    setBusy(false);
    if (outcome.kind === 'refused') setRefusal(outcome.refusal);
    else if (outcome.kind === 'done') options.onClose();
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
  /** Deletes the lines; resolves to how the delete went. */
  onDelete: () => Promise<WindowOutcome<string[]>>;
  onClose: () => void;
}

/**
 * The Delete window: Delete deletes the lines and closes the window, or keeps
 * it open with the server's refusals; a failed request keeps it open as it
 * was. Cancel deletes nothing.
 */
export const createDeleteWindow = (options: DeleteWindowOptions) => {
  const [busy, setBusy] = createSignal(false);
  const [refusals, setRefusals] = createSignal<string[]>([]);

  const remove = async () => {
    if (busy()) return;
    setBusy(true);
    setRefusals([]);
    const outcome = await options.onDelete();
    setBusy(false);
    if (outcome.kind === 'refused') setRefusals(outcome.refusal);
    else if (outcome.kind === 'done') options.onClose();
  };

  return { busy, refusals, remove, cancel: options.onClose };
};
