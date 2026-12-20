import { For, Show, type JSX } from 'solid-js';
import { documentHref } from '../../../nav/storeRelativePath';
import { ChevronLeftIcon } from '../../icons';
import styles from './RecordHeader.module.css';

/*
 * RecordHeader — the top of a grouped-panels detail page: a link back to the
 * list, the record's name with its status beside it, one quiet line of facts
 * under it, and the page's actions (History, More) at the end of the title
 * row.
 *
 * Three kinds of information, three treatments:
 *  - status (Active / Inactive) is a badge beside the name: it is the one
 *    fact that changes how the record is treated;
 *  - what the record IS (code, unit, type) is the grey facts line;
 *  - which level a change applies to (`scope`) is its own line under the
 *    facts, with an icon, so it is read before any Edit on the page.
 *
 * The name is a heading at `level` (default 2): on a page whose app-bar
 * breadcrumb leaf is already the <h1>, this must not be a second one.
 *
 * Brought over from the Configure prototype (#3326); see UI_ELEMENTS.md.
 */
export const RecordHeader = (props: {
  /** The list this record belongs to: a real link back to it. `to` is
   *  router-space (what navigate() takes), as a breadcrumb crumb's. */
  back?: { label: string; to: string };
  title: string;
  /** Heading level of the name (default 2). */
  level?: 1 | 2;
  /** A StatusBadge beside the title (Active, Inactive). */
  status?: JSX.Element;
  /** Facts about the record, in order; each is a short phrase. */
  facts?: JSX.Element[];
  /** Which level a change applies to, with its icon. */
  scope?: JSX.Element;
  /** Page actions, at the end of the title row (History, More). */
  actions?: JSX.Element;
}): JSX.Element => (
  <div class={styles.header} data-testid="record-header">
    <Show when={props.back}>
      {back => (
        <a
          class={styles.back}
          href={documentHref(back().to)}
          data-testid="record-header-back"
        >
          <ChevronLeftIcon aria-hidden="true" />
          {back().label}
        </a>
      )}
    </Show>
    <div class={styles.titleRow}>
      <div class={styles.titleBlock}>
        <Show
          when={props.level === 1}
          fallback={
            <h2 class={styles.title} dir="auto">
              {props.title}
            </h2>
          }
        >
          <h1 class={styles.title} dir="auto">
            {props.title}
          </h1>
        </Show>
        <Show when={props.status}>
          <span class={styles.status}>{props.status}</span>
        </Show>
      </div>
      <Show when={props.actions}>
        <div class={styles.actions}>{props.actions}</div>
      </Show>
    </div>
    <Show when={props.facts?.length}>
      <p class={styles.facts}>
        <For each={props.facts}>{fact => <span>{fact}</span>}</For>
      </p>
    </Show>
    <Show when={props.scope}>
      <p class={styles.scope}>{props.scope}</p>
    </Show>
  </div>
);
