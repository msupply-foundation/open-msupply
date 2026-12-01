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
 * `external` is for a page on another site (a tender on Health Supply Hub):
 * a plain `<a>` opening in a new tab, with no opener or referrer passed on,
 * so the router leaves it alone and the app stays where it is.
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

  // The router's own props mean nothing on a plain link, so `external` leaves
  // them off it.
  const [, anchor] = splitProps(rest, [
    'end',
    'activeClass',
    'inactiveClass',
    'replace',
    'state',
    'noScroll',
  ]);

  return (
    <Show
      when={local.external}
      fallback={
        <A {...rest} {...shared()}>
          {content()}
        </A>
      }
    >
      <a
        {...(anchor as JSX.AnchorHTMLAttributes<HTMLAnchorElement>)}
        {...shared()}
        target="_blank"
        rel="noopener noreferrer"
      >
        {content()}
      </a>
    </Show>
  );
};
