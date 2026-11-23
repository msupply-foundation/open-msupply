import { type JSX } from 'solid-js';
import styles from './InlineLinkButton.module.css';

export interface InlineLinkButtonProps {
  /** What pressing it does here: put the cursor in a field, open a window. */
  onClick: () => void;
  /** Its words, already translated: part of the sentence around it. */
  children: JSX.Element;
  /** `data-testid` (locale-stable test hook, e2e/TESTIDS.md). */
  testId?: string;
}

/*
 * InlineLinkButton — a few words inside running text that DO something on the
 * screen they are on: a notice naming a missing field, where pressing the
 * field's name puts the cursor in it. Underlined in the text's own colour, so
 * it reads as part of the sentence (and as a link) without a third colour
 * beside the sentence's own tone.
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
      role="button"
      tabIndex={0}
      class={styles.button}
      data-testid={props.testId}
      onClick={() => props.onClick()}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      {props.children}
    </span>
  );
};
