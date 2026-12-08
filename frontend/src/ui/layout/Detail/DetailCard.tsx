import { children, Show, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import styles from './DetailCard.module.css';

export interface DetailCardProps {
  /**
   * The card's title — its heading text and accessible name. Rendered
   * `dir="auto"`, so a title in another script than the screen's keeps its own
   * reading order (a plugin's configuration label, say, still untranslated in
   * the operator's locale). The heading is shrink-to-fit in the header's flex
   * row, so its own direction does not re-align the card. Optional: without
   * a title, meta or actions there is no header.
   */
  title?: string;
  /**
   * Keep the title as the card's heading for screen readers, but show nothing
   * on screen — for a card whose first content already reads as its name (the
   * tender's description heading the Tender details card). Leaving the title
   * out instead would drop the card from a screen reader's list of headings,
   * beside sibling cards that keep theirs. As Dialog's `titleHidden`.
   */
  titleHidden?: boolean;
  /**
   * One short line under the title (what the card's marks mean, say):
   * secondary text at body size, set close under the header so it reads with
   * the title rather than the body. Inline content only; it renders in a `<p>`.
   */
  subtitle?: JSX.Element;
  /**
   * A badge on the title's own line, straight after the title — a
   * `StatusBadge` saying who sees the card's contents, on the tender Plan
   * tab's documents cards ("Your team only"). It wraps under the title when
   * the line runs out of room. Shown only with a visible title.
   */
  titleBadge?: JSX.Element;
  /** Header-end actions (e.g. Edit/Delete IconButtons). */
  actions?: JSX.Element;
  /** The card body — arbitrary content (DetailSection/DetailRow, tables,
   *  sub-headings). No layout is imposed; the caller composes it. */
  children: JSX.Element;
  /**
   * Surface treatment. `raised` (default) is the shadowed card, for a few
   * cards standing apart on the page. `bordered` trades the shadow for a
   * hairline — for a long, uniform run of them (a record's history down a
   * timeline), where a shadow per card stacks into visual noise and the
   * separation only needs stating once per edge. `panel` is a group of fields
   * on a shaded page body (Page `shaded`): the raised fill, a hairline, a
   * small radius and no shadow (spec/procurement/ui-surface.md § S1).
   * TO-DO: only the tender page and the Simple dispensing screen use
   * `panel`. Once stakeholders approve the look, it becomes the surface for
   * every group of fields on a page body (#2172).
   */
  surface?: 'raised' | 'bordered' | 'panel';
  /**
   * Spacing. `default` is a miniature detail view's room; `compact` tightens
   * the padding, the gaps and the title for a dense grid of many small cards
   * (the Simple dispensing screen's medicines), so more fit on one screen.
   */
  density?: 'default' | 'compact';
  /**
   * A quiet line under the title — a unit, a state badge — that belongs with
   * the name rather than with the body. In the `inline` layout it stays with
   * the title at the inline start.
   */
  meta?: JSX.Element;
  /**
   * `stacked` (default): the header over the body. `inline`: one row — the
   * title and meta at the inline start, taking the room and wrapping, the body
   * at the inline end, sized to its content. For a grid of many small cards
   * whose body is a short row of controls (the Simple dispensing screen's
   * amounts on a phone), so a card costs one row of the screen rather than
   * two. The caller decides when, e.g. by viewport (createMediaQuery).
   */
  layout?: 'stacked' | 'inline';
  /**
   * The card is one step of a numbered sequence, so its number shows in a ring
   * before the title, drawn as the step tabs draw a step's number (Tabs
   * `step`). For a window that walks a record's steps in order (the tender's
   * Review and confirm window: 1 Plan, 2 Items, 3 Source). The ring is
   * decoration (`aria-hidden`): the title names the card, and the order of
   * the cards gives the sequence. Needs a title.
   */
  step?: number;
  /**
   * A small icon before the title, in the secondary text colour, for cards
   * that stand for the options of a menu with the same icons (the tender
   * Items tab's ways to add items, one card per Add items option). Secondary
   * rather than the title's colour (`SectionTitle`) or a tinted chip
   * (`DashboardCard`), as the tenders prototype draws those cards' icons.
   * Decoration only (`aria-hidden`): the title names the card. Needs a title.
   */
  icon?: JSX.Element;
  /**
   * What the card still needs, as a short note after the title on its line,
   * in the warning tone: the tender's Review and confirm window marks a step
   * holding a gap "· 1 to fix". Outside the heading, so the heading keeps the
   * card's name. Needs a title.
   */
  attention?: JSX.Element;
  /**
   * Header treatment. `plain` (default): the header sits in the card's
   * padding, over the body. `band`: the header is a lightly tinted strip
   * across the card's top, edged by a hairline, with the body under it — for
   * a few sections stacked in one window, where each section's header (its
   * step number, its title, a link at its end) should read as the section's
   * top edge. The band's title is semibold rather than bold, a section label
   * rather than a record's name. Pair it with `surface="bordered"`, so the
   * band's hairline meets the card's own.
   */
  header?: 'plain' | 'band';
  /**
   * The title's heading rank (`<h2>`–`<h4>`), default 2. Pick the rank that
   * keeps the outline right, not the size: a card inside a dialog, whose own
   * title is the `<h2>`, takes 3. The look doesn't change.
   */
  headingLevel?: 2 | 3 | 4;
  /**
   * Keep the title to one line, cut short with an ellipsis, the whole of it
   * on hover (`title`). For a grid of cards that should share one shape
   * whatever their names (the Simple dispensing screen's medicines). The
   * heading's text stays the whole title, so assistive technology reads it
   * all. Off by default: a title wraps.
   */
  truncateTitle?: boolean;
  /** `data-testid` on the card's root (e2e/TESTIDS.md). */
  testId?: string;
}

/*
 * DetailCard — a card with header actions, titled unless a page-level tab
 * already names it, for when several records of the same kind are stacked as
 * cards rather than one page being the whole
 * detail view (spec/ui-standards/components.md § Detail views). Extends the
 * DetailContainer/DetailSection/DetailRow/RecordNameHeader family with the one
 * shape it doesn't cover: a miniature detail view per record, each with its
 * own Edit/Delete-style actions in the header. Reuses the card-surface tokens
 * DashboardCard/WidgetCard already established (surface-raised, radius-lg, a
 * light shadow) rather than inventing new ones. Presentational only — the
 * caller owns the data, the actions' handlers, and the body's composition.
 * Lives inside a CardGrid when several are stacked.
 */
/*
 * The icon before a shown title. Its own component, so the icon prop is read
 * (and its element built) only once a title is on screen, and only once: the
 * resolved `children` serves both the test and the insertion.
 */
const TitleIcon = (props: { icon?: JSX.Element }): JSX.Element => {
  const icon = children(() => props.icon);
  return (
    <Show when={icon()}>
      <span class={styles.icon} aria-hidden="true">
        {icon()}
      </span>
    </Show>
  );
};

export const DetailCard = (props: DetailCardProps): JSX.Element => {
  // `actions`, `meta` and `subtitle` are lazy JSX getters read in both the
  // <Show> test and the insertion — resolve once so they aren't instantiated
  // twice (kdd/solid-reactivity-pitfalls §3). `icon` is resolved the same way
  // inside TitleIcon, so it is built only when the title shows.
  const actions = children(() => props.actions);
  const subtitle = children(() => props.subtitle);
  const meta = children(() => props.meta);
  const titleBadge = children(() => props.titleBadge);
  const attention = children(() => props.attention);
  const shownTitle = () => (props.titleHidden ? undefined : props.title);
  const heading = () => `h${props.headingLevel ?? 2}`;
  return (
    <section
      class={styles.card}
      data-surface={props.surface ?? 'raised'}
      data-density={props.density ?? 'default'}
      data-layout={props.layout ?? 'stacked'}
      data-header={props.header ?? 'plain'}
      data-testid={props.testId}
    >
      <Show when={props.titleHidden && props.title}>
        <Dynamic component={heading()} class={styles.hiddenTitle} dir="auto">
          {props.title}
        </Dynamic>
      </Show>
      <Show when={shownTitle() || meta() || actions() || subtitle()}>
        <div class={styles.head}>
          <Show when={shownTitle() || meta() || actions()}>
            <div class={styles.header}>
              <Show when={shownTitle() || meta()}>
                <div class={styles.heading}>
                  <Show when={shownTitle()}>
                    <div
                      class={styles.titleLine}
                      data-badged={titleBadge() ? '' : undefined}
                    >
                      <Show when={props.step !== undefined}>
                        <span class={styles.step} aria-hidden="true">
                          {props.step}
                        </span>
                      </Show>
                      <TitleIcon icon={props.icon} />
                      <Dynamic
                        component={heading()}
                        class={styles.title}
                        dir="auto"
                        data-truncate={props.truncateTitle ? '' : undefined}
                        title={props.truncateTitle ? shownTitle() : undefined}
                      >
                        {shownTitle()}
                      </Dynamic>
                      <Show when={titleBadge()}>{titleBadge()}</Show>
                      <Show when={attention()}>
                        <span class={styles.attention}>{attention()}</span>
                      </Show>
                    </div>
                  </Show>
                  <Show when={meta()}>
                    <div class={styles.meta}>{meta()}</div>
                  </Show>
                </div>
              </Show>
              <Show when={actions()}>
                <div class={styles.actions}>{actions()}</div>
              </Show>
            </div>
          </Show>
          <Show when={subtitle()}>
            <p class={styles.subtitle}>{subtitle()}</p>
          </Show>
        </div>
      </Show>
      <div class={styles.body}>{props.children}</div>
    </section>
  );
};
