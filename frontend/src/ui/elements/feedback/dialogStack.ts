import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';

/*
 * The open dialogs, in the order they opened: the last is the one on top
 * (spec/keyboard KB-1: only the dialog on top answers keys).
 *
 * A modal dialog shuts out everything beneath it, a dialog under it included,
 * so only the top one may answer keys. The keyboard layer resolves a shortcut
 * by "last registered wins", which shadows a lower dialog's binding only while
 * the top one claims the same key: a review dialog whose Replace is disabled
 * declines Alt+S, and the search reached the store editor's Save beneath it,
 * which saved and closed the editor under the review (#2768). Dialog folds
 * `answersKeys` into its own actions and its content's surface flag.
 *
 * Module-level, like the action registry it gates: the top layer is one per
 * document.
 */

const [stack, setStack] = createSignal<readonly symbol[]>([]);

/** Mark a dialog open, on top of any already open. */
export const openDialog = (id: symbol): void => {
  setStack(open => [...open.filter(other => other !== id), id]);
};

/** Mark a dialog closed, wherever it sits. */
export const closeDialog = (id: symbol): void => {
  setStack(open =>
    open.includes(id) ? open.filter(other => other !== id) : open
  );
};

/** Whether this dialog is the one on top. Reactive. */
export const isTopDialog = (id: symbol): boolean => stack().at(-1) === id;

/**
 * Whether a dialog joins the stack: while it's open, unless it leaves the
 * keyboard with the dialog beneath (`takesKeys={false}`, the command
 * palette).
 */
export const joinsStack = (open: boolean, takesKeys?: boolean): boolean =>
  open && takesKeys !== false;

/**
 * Whether a dialog answers keys — its own Save and Cancel and every action
 * its content declares: while it's open and on top. A dialog that doesn't
 * take the keyboard isn't on the stack, so it answers whenever it's open,
 * alongside the dialog beneath it.
 */
export const answersKeys = (
  open: boolean,
  takesKeys: boolean | undefined,
  onTop: boolean
): boolean => open && (takesKeys === false || onTop);

/**
 * One dialog's place on the stack, for as long as its owner lives: it joins
 * when it opens and leaves when it closes or unmounts. Returns whether it
 * answers keys now.
 *
 * Joins through a memo: a dialog's `open` is often derived, and re-running
 * the join while it stays true would lift it back over a dialog opened since
 * (the store editor over its own estimates review).
 */
export const createStackEntry = (
  open: () => boolean,
  takesKeys: () => boolean | undefined
): (() => boolean) => {
  const id = Symbol('dialog');
  const joined = createMemo(() => joinsStack(open(), takesKeys()));
  createEffect(() => {
    if (joined()) openDialog(id);
    else closeDialog(id);
  });
  onCleanup(() => closeDialog(id));
  return () => answersKeys(open(), takesKeys(), isTopDialog(id));
};
