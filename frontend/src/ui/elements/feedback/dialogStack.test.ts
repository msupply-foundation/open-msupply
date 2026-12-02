import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  answersKeys,
  closeDialog,
  createStackEntry,
  isTopDialog,
  joinsStack,
  openDialog,
} from './dialogStack';

/*
 * OMS-REG-KBD-01.32 / .33 (spec/keyboard KB-1): only the dialog on top
 * answers keys; the command palette leaves them with the dialog beneath it.
 * #2768: Alt+S in the
 * consumption estimates review, whose Replace was disabled, reached the store
 * editor's Save beneath it.
 */

const editor = Symbol('store editor');
const review = Symbol('review');
const confirm = Symbol('confirm');

afterEach(() => {
  for (const id of [editor, review, confirm]) closeDialog(id);
});

describe('the dialog stack', () => {
  it('puts the dialog opened last on top', () => {
    openDialog(editor);
    expect(isTopDialog(editor)).toBe(true);
    openDialog(review);
    expect(isTopDialog(review)).toBe(true);
    expect(isTopDialog(editor)).toBe(false);
  });

  it('hands the top back to the dialog beneath when the top one closes', () => {
    openDialog(editor);
    openDialog(review);
    closeDialog(review);
    expect(isTopDialog(editor)).toBe(true);
  });

  it('leaves the top alone when a dialog beneath it closes', () => {
    openDialog(editor);
    openDialog(review);
    openDialog(confirm);
    closeDialog(review);
    expect(isTopDialog(confirm)).toBe(true);
    closeDialog(confirm);
    expect(isTopDialog(editor)).toBe(true);
  });

  it('moves a dialog opened again to the top, once', () => {
    openDialog(editor);
    openDialog(review);
    openDialog(editor);
    expect(isTopDialog(editor)).toBe(true);
    closeDialog(editor);
    expect(isTopDialog(review)).toBe(true);
  });

  it('has no top once every dialog is closed', () => {
    openDialog(editor);
    closeDialog(editor);
    expect(isTopDialog(editor)).toBe(false);
  });
});

describe('joinsStack and answersKeys', () => {
  it('stacks an open dialog that takes the keyboard', () => {
    expect(joinsStack(true)).toBe(true);
    expect(joinsStack(false)).toBe(false);
    expect(joinsStack(true, false)).toBe(false);
  });

  it('answers keys only while open and on top', () => {
    expect(answersKeys(true, undefined, true)).toBe(true);
    expect(answersKeys(true, undefined, false)).toBe(false);
    expect(answersKeys(false, undefined, true)).toBe(false);
  });

  it('lets a dialog that leaves the keyboard answer while open', () => {
    expect(answersKeys(true, false, false)).toBe(true);
    expect(answersKeys(false, false, false)).toBe(false);
  });
});

// A stack entry joins in an effect, so each step flushes through a fresh
// root before reading
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('createStackEntry', () => {
  it('hands the keyboard to a dialog opened over another, and back', async () => {
    const [reviewOpen, setReviewOpen] = createSignal(false);
    let editorActive = () => false;
    let reviewActive = () => false;
    const dispose = createRoot(dispose => {
      editorActive = createStackEntry(
        () => true,
        () => undefined
      );
      reviewActive = createStackEntry(reviewOpen, () => undefined);
      return dispose;
    });
    await flush();
    expect(editorActive()).toBe(true);
    expect(reviewActive()).toBe(false);

    setReviewOpen(true);
    await flush();
    expect(editorActive()).toBe(false);
    expect(reviewActive()).toBe(true);

    setReviewOpen(false);
    await flush();
    expect(editorActive()).toBe(true);
    dispose();
  });

  it("doesn't lift a dialog back over one opened since when its open re-reads true", async () => {
    // The store editor's `open` is derived: it re-evaluates while the review
    // is up, staying true
    const [editorTick, setEditorTick] = createSignal(0);
    let editorActive = () => false;
    let reviewActive = () => false;
    const dispose = createRoot(dispose => {
      editorActive = createStackEntry(
        () => editorTick() >= 0,
        () => undefined
      );
      reviewActive = createStackEntry(
        () => true,
        () => undefined
      );
      return dispose;
    });
    await flush();
    setEditorTick(1);
    await flush();
    expect(reviewActive()).toBe(true);
    expect(editorActive()).toBe(false);
    dispose();
  });

  it('leaves the keyboard with the dialog beneath a palette', async () => {
    let editorActive = () => false;
    let paletteActive = () => false;
    const dispose = createRoot(dispose => {
      editorActive = createStackEntry(
        () => true,
        () => undefined
      );
      paletteActive = createStackEntry(
        () => true,
        () => false
      );
      return dispose;
    });
    await flush();
    expect(editorActive()).toBe(true);
    expect(paletteActive()).toBe(true);
    dispose();
  });

  it('leaves the stack when its owner is disposed', async () => {
    let editorActive = () => false;
    const disposeEditor = createRoot(dispose => {
      editorActive = createStackEntry(
        () => true,
        () => undefined
      );
      return dispose;
    });
    const disposeReview = createRoot(dispose => {
      createStackEntry(
        () => true,
        () => undefined
      );
      return dispose;
    });
    await flush();
    expect(editorActive()).toBe(false);
    disposeReview();
    expect(editorActive()).toBe(true);
    disposeEditor();
  });
});
