import { Show, type JSX } from 'solid-js';
import { A } from '@solidjs/router';
import { Spinner } from '../feedback/Spinner';
import styles from './InlineLinkButton.module.css';

interface InlineLinkButtonBase {
  /** Its words, already translated: part of the sentence around it. */
  children: JSX.Element;
  /**
   * Its colour: `text` (default), the sentence's own, for words inside a
   * notice that names what to fix; `action`, the action blue's readable shade
   * (`--secondary-text`, 4.5:1 on a card in both themes), for an action that
   * ends a sentence, such as a success alert's Dismiss or the Change after a
   * chosen value, or one that starts it, such as a card's Download the
   * template (the tenders prototype's blue links, with links inside an amber
   * notice keeping the text colour).
   */
  tone?: 'text' | 'action';
  /**
   * `polite` makes its own words a live region, as Button's `aria-live`, so a
   * screen reader reads out a label swap after the press ("Saved", "Download
   * failed"). Set it from the start: a live region has to exist before its
   * text changes for the change to be read.
   */
  'aria-live'?: 'polite' | 'off';
  /** `data-testid` (locale-stable test hook, e2e/TESTIDS.md). */
  testId?: string;
  /**
   * The focusable element, the span or the link — what a focus target binds
   * to (ui/utils/createFocusTarget), as DateField forwards its own `ref`.
   */
  ref?: (el: HTMLElement) => void;
}

/** Acts on the screen it is on: a button. */
interface InlineButtonProps extends InlineLinkButtonBase {
  /**
   * What pressing it does here: put the cursor in a field, open a window,
   * start a download.
   */
  onClick: () => void;
  /**
   * The action it started is still running (a file being handed over): a
   * small spinning ring before the words (`Spinner`, decorative, at the
   * text's size), a progress cursor, `aria-busy`, and `aria-disabled`, so a
   * second press does nothing until it ends. As Button's `loading`, it reads
   * as busy rather than disabled: the words keep their colour.
   */
  busy?: boolean;
  href?: undefined;
}

/** Goes somewhere: a link with the same look. */
interface InlineLinkProps extends InlineLinkButtonBase {
  /**
   * Where it goes, an in-app route: the words are then the router's link,
   * for a notice naming what to fix on another page (the tender's Review and
   * confirm window's gaps, each opening its tab).
   */
  href: string;
  /** Also run on the way, such as closing the window the link is in. */
  onClick?: () => void;
  busy?: undefined;
}

export type InlineLinkButtonProps = InlineButtonProps | InlineLinkProps;

/*
 * InlineLinkButton — a few words inside running text that DO something on the
 * screen they are on: a notice naming a missing field, where pressing the
 * field's name puts the cursor in it, or a card's sentence whose first words
 * download a file. Underlined in the text's own colour, so it reads as part of
 * the sentence (and as a link) without a third colour beside the sentence's
 * own tone. `tone="action"` colours it the action blue instead, for an action
 * that ends or starts a sentence rather than words inside it.
 *
 * A button by default: it goes nowhere, so there is nothing to open in a new
 * tab. A download it starts is the app saving a file it holds, not a page to
 * open. Given an `href` it is the router's link instead, drawn the same way,
 * for words in a notice that go to another page, so assistive technology
 * names it a link and it opens in a new tab like any other. (RecordLink and
 * LinkButton are the controls that go to another record or screen outside a
 * sentence.)
 *
 * A `<span role="button">`, not a native `<button>`: browsers lay a button out
 * as one unbreakable box even with `display: inline`, so a long link ("1 item
 * is missing a total quantity") dropped to a line of its own at tablet width
 * or 200% zoom instead of wrapping with the sentence. A span wraps like the
 * words around it. What the native element gave for free is added here: in
 * the tab order (tabIndex 0), Enter presses it on keydown and Space on keyup,
 * as a button does, and Space doesn't scroll the page. While `busy` it stays
 * in the tab order (focus isn't lost mid-action) but presses do nothing.
 *
 * Inline in a sentence it is exempt from the target-size minimum (WCAG 2.2 SC
 * 2.5.8, inline exception), and takes the shared focus ring.
 */
export const InlineLinkButton = (props: InlineLinkButtonProps) => {
  const press = () => {
    if (!props.busy) props.onClick?.();
  };
  const onKeyDown: JSX.EventHandler<HTMLSpanElement, KeyboardEvent> = event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      press();
    } else if (event.key === ' ') {
      // Pressed on keyup, as a native button is; stop the page scrolling.
      event.preventDefault();
    }
  };
  const onKeyUp: JSX.EventHandler<HTMLSpanElement, KeyboardEvent> = event => {
    if (event.key === ' ') {
      event.preventDefault();
      press();
    }
  };
  return (
    <Show
      when={props.href}
      fallback={
        <span
          ref={el => props.ref?.(el)}
          role="button"
          tabIndex={0}
          class={styles.button}
          data-tone={props.tone ?? 'text'}
          aria-busy={props.busy ? 'true' : undefined}
          aria-disabled={props.busy ? 'true' : undefined}
          aria-live={props['aria-live']}
          data-testid={props.testId}
          onClick={press}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
        >
          <Show when={props.busy}>
            <span class={styles.busyRing}>
              <Spinner sizeEm={0.85} decorative />
            </span>
          </Show>
          {props.children}
        </span>
      }
    >
      {href => (
        // A native link: Enter follows it and the browser offers a new tab,
        // so none of the span's key handling is needed.
        <A
          ref={el => props.ref?.(el)}
          href={href()}
          class={styles.button}
          data-tone={props.tone ?? 'text'}
          aria-live={props['aria-live']}
          data-testid={props.testId}
          onClick={press}
        >
          {props.children}
        </A>
      )}
    </Show>
  );
};
