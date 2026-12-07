import { splitProps, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import styles from './Text.module.css';

export type TextVariant =
  'body' | 'bodySmall' | 'heading' | 'leadHeading' | 'subtitle';
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export interface TextProps extends JSX.HTMLAttributes<HTMLElement> {
  /**
   * The type style — size + line-height + weight only. Never colour.
   * `leadHeading` is the larger step a page body leads with when it has no
   * table or form yet: an empty page's heading, as on the tender Items tab
   * (the size and weight EmptyState's "Nothing here" uses). One per screen
   * at most; a section or card heading is `heading`.
   */
  variant?: TextVariant;
  /**
   * Heading rank (`<h1>`–`<h6>`), for `variant="heading"` and
   * `variant="leadHeading"` only. Decoupled from the visual size (WCAG 2.2 /
   * principle #9): pick the level that keeps the document outline correct,
   * not the one that "looks the right size". Ignored once `as` is set.
   * Defaults to 2 (a heading is usually the top of its region).
   */
  level?: HeadingLevel;
  /** Render a different element without changing the visual style. */
  as?: string;
  /**
   * Render in the monospace family (`--font-mono`) — codes, batches, IDs &
   * dense identifiers (ui-standards › typography). A family swap only:
   * orthogonal to `variant` (compose with `bodySmall` for the spec's
   * slightly-smaller code) and sets no colour, so the container still owns it.
   */
  mono?: boolean;
}

/* Default element per variant. The headings' rank is overridden by `level`
   below. */
const DEFAULT_ELEMENT: Record<TextVariant, string> = {
  body: 'p',
  bodySmall: 'p',
  heading: 'h2',
  leadHeading: 'h2',
  subtitle: 'p',
};

/**
 * The element Text renders: `as` if set; for the heading variants, the
 * heading of rank `level` (h2 by default); otherwise the variant's own.
 */
export const textElement = (
  variant: TextVariant,
  level?: HeadingLevel,
  as?: string
): string =>
  as ??
  (variant === 'heading' || variant === 'leadHeading'
    ? `h${level ?? 2}`
    : DEFAULT_ELEMENT[variant]);

/*
 * Text — the shared type primitive. Deliberately hand-rolled, pure CSS: there's
 * no interaction or a11y contract to buy, just the app's type styles (body /
 * bodySmall / heading / subtitle, ported from the current app's MUI body1 /
 * body2 / h6 / subtitle1 — see TEXT_SPEC_DRAFT.md — plus leadHeading, the
 * one larger heading step: the size EmptyState's heading has, for an empty
 * page's heading; kdd/typography-text).
 *
 * Two rules define its scope:
 *  - It sets size/line-height/weight only, NEVER colour — `color: inherit`, so
 *    the container decides (a cell's subtext is secondary because the CELL sets
 *    it, not because a variant is colour-locked). Colour lives with the context
 *    that owns the contrast/meaning responsibility.
 *  - Reach for it only where an area COMPOSES a variable arrangement of text
 *    (a SidePanel, a cell's main + subtext). A single fixed text role — a
 *    Button label, a table header `th` — stays styled by its own component and
 *    takes raw text; don't wrap that in <Text>.
 */
export const Text = (props: TextProps) => {
  const [local, rest] = splitProps(props, [
    'variant',
    'level',
    'as',
    'mono',
    'class',
    'children',
  ]);
  const variant = (): TextVariant => local.variant ?? 'body';
  const element = () => textElement(variant(), local.level, local.as);
  const cls = () => {
    const parts = [styles[variant()]];
    if (local.mono) parts.push(styles.mono);
    if (local.class) parts.push(local.class);
    return parts.join(' ');
  };

  return (
    <Dynamic component={element()} class={cls()} {...rest}>
      {local.children}
    </Dynamic>
  );
};
