import { createEffect, createSignal, on } from 'solid-js';

/**
 * A typed box's buffer: the user's typing is held locally and committed when
 * the box is left (blur or Enter), so each keystroke is not a save. The
 * buffer follows the saved value when that changes while the box is not being
 * typed in.
 *
 * A commit resolves to whether the server kept it. One that isn't kept
 * (refused, or the server not reached) holds what was typed: the plan read
 * again after another field's save doesn't overwrite it, and leaving the box
 * commits it again even when it now matches the saved value, so the user can
 * also save the server's value back. The hold ends once a commit of this box
 * is kept, or the box goes (the tab is left). Typing in it again makes it an
 * ordinary draft, committed on leaving, whose outcome then decides.
 */
export const createCommitDraft = <T>(
  saved: () => T,
  commit: (value: T) => Promise<boolean>
) => {
  const [draft, setDraft] = createSignal<T>(saved());
  let focused = false;
  // Typed but not yet kept: from a commit until the server keeps one.
  let holding = false;
  let attempt = 0;
  createEffect(
    on(
      saved,
      value => {
        if (!focused && !holding) setDraft(() => value);
      },
      { defer: true }
    )
  );
  const flush = () => {
    if (draft() === saved() && !holding) return;
    holding = true;
    const mine = ++attempt;
    void commit(draft()).then(kept => {
      if (!kept || mine !== attempt) return;
      holding = false;
      if (!focused) setDraft(() => saved());
    });
  };
  return {
    draft,
    onInput: (value: T) => setDraft(() => value),
    onFocus: () => {
      focused = true;
    },
    onBlur: () => {
      focused = false;
      flush();
    },
    onEnter: flush,
  };
};
