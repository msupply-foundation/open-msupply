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
 * A native <button type="button">, not a link: it goes nowhere, so there is
 * nothing to open in a new tab (RecordLink and LinkButton are the controls
 * that go to another screen). Inline in a sentence it is exempt from the
 * target-size minimum (WCAG 2.2 SC 2.5.8, inline exception), and keeps the
 * shared focus ring.
 */
export const InlineLinkButton = (props: InlineLinkButtonProps) => (
  <button
    type="button"
    class={styles.button}
    data-testid={props.testId}
    onClick={() => props.onClick()}
  >
    {props.children}
  </button>
);
