import { A } from '@solidjs/router';
import {
  children,
  Show,
  splitProps,
  type ComponentProps,
  type JSX,
} from 'solid-js';
import type { ButtonProps } from './Button';
import { collapseTier, type Collapsible } from './collapsible';
import { isExternalHref } from './externalHref';
import styles from './Button.module.css';

export interface LinkButtonProps extends ComponentProps<typeof A> {
  /** The destination, router-space — what `navigate()` takes. */
  href: string;
  icon?: JSX.Element;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  iconPosition?: ButtonProps['iconPosition'];
  collapsible?: Collapsible;
}

/*
 * LinkButton — a control that looks like a Button but GOES somewhere: another
 * screen, with nothing else to do first (#271). It is the router's `<A>`, so it
 * is a real link: right-click → "Open link in new tab", Cmd/Ctrl-click and
 * middle-click do what the user's browser does with a link, and the router
 * keeps a plain click in the app. `<A>` resolves `href` against the mount, as
 * RecordLink's does.
 *
 * An address with a scheme (`https:`, `geo:`, `mailto:`) is outside the app and
 * renders as a plain `<a>`, out of the router's hands. The router's `<A>` only
 * treats an address with `//` as external: it would resolve `geo:…` against
 * the mount and keep the click in the app, landing on "Not found". Give an
 * external one `target="_blank"`, `rel="noopener noreferrer"` and an
 * external-link icon (ui-standards § external link).
 *
 * Only for pure navigation. A button that saves, confirms or closes first and
 * moves on after is still a Button — there is nothing to open in a new tab.
 * Shares Button.module.css, so the two can't drift; no ripple, since the click
 * leaves the screen.
 */
export const LinkButton = (props: LinkButtonProps): JSX.Element => {
  const [local, rest] = splitProps(props, [
    'icon',
    'variant',
    'size',
    'iconPosition',
    'collapsible',
    'children',
    'class',
  ]);
  // Each is read twice below (the <Show> test + the insertion) — resolve once
  // (kdd/solid-reactivity-pitfalls §3).
  const icon = children(() => local.icon);
  const label = children(() => local.children);
  // What the router's `<A>` takes beyond a plain anchor; an external link
  // drops it rather than writing it onto the element as attributes.
  const [, anchorProps] = splitProps(rest, [
    'state',
    'activeClass',
    'inactiveClass',
    'end',
    'noScroll',
    'replace',
  ]);

  const look = () => ({
    class: local.class ? `${styles.button} ${local.class}` : styles.button,
    'data-variant': local.variant ?? 'primary',
    'data-size': local.size ?? 'medium',
    'data-icon-position': local.iconPosition ?? 'start',
    'data-collapsible': collapseTier(local.collapsible),
  });
  const content = (
    <>
      <Show when={icon()}>
        <span class={styles.icon}>{icon()}</span>
      </Show>
      <Show when={label()}>
        <span class={styles.label}>{label()}</span>
      </Show>
    </>
  );

  return (
    <Show
      when={isExternalHref(props.href)}
      fallback={
        <A {...rest} {...look()}>
          {content}
        </A>
      }
    >
      <a {...anchorProps} {...look()}>
        {content}
      </a>
    </Show>
  );
};
