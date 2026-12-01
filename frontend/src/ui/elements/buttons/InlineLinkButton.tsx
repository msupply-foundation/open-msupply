import { type JSX } from 'solid-js';
import styles from './InlineLinkButton.module.css';

export interface InlineLinkButtonProps {
  /** What pressing it does here: put the cursor in a field, open a window. */
  onClick: () => void;
  /** Its words, already translated: part of the sentence around it. */
  children: JSX.Element;
  /**
   * Its colour: `text` (default), the sentence's own, for words inside a
   * notice that names what to fix; `action`, the action blue links use, for
   * an action that ends a sentence, such as a success alert's Dismiss or the
   * Change after a chosen value (the tenders prototype's blue links, with
   * links inside an amber notice keeping the text colour).
   */
  tone?: 'text' | 'action';
  /** `data-testid` (locale-stable test hook, e2e/TESTIDS.md). */
  testId?: string;
  /**
   * The focusable span — what a focus target binds to
   * (ui/utils/createFocusTarget), as DateField forwards its own `ref`.
   */
  ref?: (el: HTMLSpanElement) => void;
}

/*
 * InlineLinkButton — a few words inside running text that DO something on the
 * screen they are on: a notice naming a missing field, where pressing the
 * field's name puts the cursor in it. Underlined in the text's own colour, so
 * it reads as part of the sentence (and as a link) without a third colour
 * beside the sentence's own tone. `tone="action"` colours it the action blue
 * instead, for an action that ends a sentence rather than words inside it.
 *
 * A button, not a link: it goes nowhere, so there is nothing to open in a new
 * tab (RecordLink and LinkButton are the controls that go to another screen).
 *
 * A `<span role="button">`, not a native `<button>`: browsers lay a button out
 * as one unbreakable box even with `display: inline`, so a long link ("1 item
 * is missing a total quantity") dropped to a line of its own at tablet width
 * or 200% zoom instead of wrapping with the sentence. A span wraps like the
 * words around it. What the native element gave for free is added here: in
 * the tab order (tabIndex 0), Enter presses it on keydown and Space on keyup,
 * as a button does, and Space doesn't scroll the page.
 *
 * Inline in a sentence it is exempt from the target-size minimum (WCAG 2.2 SC
 * 2.5.8, inline exception), and takes the shared focus ring.
 */
export const InlineLinkButton = (props: InlineLinkButtonProps) => {
  const onKeyDown: JSX.EventHandler<HTMLSpanElement, KeyboardEvent> = event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      props.onClick();
    } else if (event.key === ' ') {
      // Pressed on keyup, as a native button is; stop the page scrolling.
      event.preventDefault();
    }
  };
  const onKeyUp: JSX.EventHandler<HTMLSpanElement, KeyboardEvent> = event => {
    if (event.key === ' ') {
      event.preventDefault();
      props.onClick();
    }
  };
  return (
    <span
      ref={el => props.ref?.(el)}
      role="button"
      tabIndex={0}
      class={styles.button}
      data-tone={props.tone ?? 'text'}
      data-testid={props.testId}
      onClick={() => props.onClick()}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      {props.children}
    </span>
  );
};
