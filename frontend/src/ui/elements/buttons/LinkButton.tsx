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
  /** The destination: router-space (what `navigate()` takes), or a full web
   * address when `external`. */
  href: string;
  /** A page on another site: a plain link opening in a new tab, outside the
   * router. */
  external?: boolean;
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
 * Two kinds of link leave the app and render as a plain `<a>`, out of the
 * router's hands:
 * - `external`, a page on another site (a tender on Health Supply Hub): it
 *   opens in a new tab, with no opener or referrer passed on, so the app
 *   stays where it is.
 * - Any address with a scheme (`https:`, `geo:`, `mailto:`). The router's
 *   `<A>` only treats an address with `//` as external: it would resolve
 *   `geo:…` against the mount and keep the click in the app, landing on "Not
 *   found". The caller gives it `target="_blank"`, `rel="noopener
 *   noreferrer"` and an external-link icon as it needs (ui-standards §
 *   external link).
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
    'external',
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

  const shared = () => ({
    class: local.class ? `${styles.button} ${local.class}` : styles.button,
    'data-variant': local.variant ?? 'primary',
    'data-size': local.size ?? 'medium',
    'data-icon-position': local.iconPosition ?? 'start',
    'data-collapsible': collapseTier(local.collapsible),
  });
  const content = () => (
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
      when={local.external || isExternalHref(props.href)}
      fallback={
        <A {...rest} {...shared()}>
          {content()}
        </A>
      }
    >
      <a
        {...(anchorProps as JSX.AnchorHTMLAttributes<HTMLAnchorElement>)}
        {...shared()}
        target={local.external ? '_blank' : anchorProps.target}
        rel={local.external ? 'noopener noreferrer' : anchorProps.rel}
      >
        {content()}
      </a>
    </Show>
  );
};
