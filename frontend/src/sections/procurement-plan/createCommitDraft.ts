import { createEffect, createSignal, on } from 'solid-js';

/**
 * A text field's buffer: the user's typing is held locally and committed when
 * the field is left (blur or Enter), so each keystroke is not a save. The
 * buffer follows the saved value when that changes while the field is not being
 * typed in, and keeps what was typed when the save is rejected (the saved value
 * is unchanged, so nothing resyncs it).
 */
export const createCommitDraft = (
  saved: () => string,
  commit: (text: string) => void
) => {
  const [draft, setDraft] = createSignal(saved());
  let focused = false;
  createEffect(
    on(
      saved,
      value => {
        if (!focused) setDraft(value);
      },
      { defer: true }
    )
  );
  const flush = () => {
    if (draft() !== saved()) commit(draft());
  };
  return {
    draft,
    onInput: (text: string) => setDraft(text),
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
