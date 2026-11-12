import { children, Show, type JSX } from 'solid-js';
import styles from './DetailCard.module.css';

export interface DetailCardProps {
  /**
   * The card's title — its heading text and accessible name. Rendered
   * `dir="auto"`, so a title in another script than the screen's keeps its own
   * reading order (a plugin's configuration label, say, still untranslated in
   * the operator's locale). The heading is shrink-to-fit in the header's flex
   * row, so its own direction does not re-align the card.
   */
  title: string;
  /**
   * One short line under the title (what the card's marks mean, say):
   * secondary text at body size, set close under the header so it reads with
   * the title rather than the body. Inline content only; it renders in a `<p>`.
   */
  subtitle?: JSX.Element;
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
   * TO-DO: only the tender page uses `panel`. Once stakeholders approve the
   * look, it becomes the surface for every group of fields on a page body
   * (#2172).
   */
  surface?: 'raised' | 'bordered' | 'panel';
  /** `data-testid` on the card's root (e2e/TESTIDS.md). */
  testId?: string;
}

/*
 * DetailCard — a titled card with header actions, for when several records of
 * the same kind are stacked as cards rather than one page being the whole
 * detail view (spec/ui-standards/components.md § Detail views). Extends the
 * DetailContainer/DetailSection/DetailRow/RecordNameHeader family with the one
 * shape it doesn't cover: a miniature detail view per record, each with its
 * own Edit/Delete-style actions in the header. Reuses the card-surface tokens
 * DashboardCard/WidgetCard already established (surface-raised, radius-lg, a
 * light shadow) rather than inventing new ones. Presentational only — the
 * caller owns the data, the actions' handlers, and the body's composition.
 * Lives inside a CardGrid when several are stacked.
 */
export const DetailCard = (props: DetailCardProps): JSX.Element => {
  // `actions` and `subtitle` are lazy JSX getters read in both the <Show> test
  // and the insertion — resolve once so they aren't instantiated twice
  // (kdd/solid-reactivity-pitfalls §3).
  const actions = children(() => props.actions);
  const subtitle = children(() => props.subtitle);
  return (
    <section
      class={styles.card}
      data-surface={props.surface ?? 'raised'}
      data-testid={props.testId}
    >
      <div class={styles.head}>
        <div class={styles.header}>
          <h2 class={styles.title} dir="auto">
            {props.title}
          </h2>
          <Show when={actions()}>
            <div class={styles.actions}>{actions()}</div>
          </Show>
        </div>
        <Show when={subtitle()}>
          <p class={styles.subtitle}>{subtitle()}</p>
        </Show>
      </div>
      <div class={styles.body}>{props.children}</div>
    </section>
  );
};
