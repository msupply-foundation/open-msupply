import type { JSX } from 'solid-js';
import styles from './PanelEdit.module.css';

/*
 * The pieces a grouped-panels page uses to edit a panel in place:
 *
 * - PanelActions: the row under an open editor (Cancel, Keep changes or
 *   Save), ruled off from the fields and pinned inline-end.
 * - KeptTag: the tag in a panel's header while it holds a kept change not
 *   yet saved ("Not saved"; the caller passes the translated word).
 *
 * Brought over from the Configure prototype (#3326); see UI_ELEMENTS.md.
 */
export const PanelActions = (props: { children: JSX.Element }) => (
  <div class={styles.actions}>{props.children}</div>
);

export const KeptTag = (props: { children: string; testId?: string }) => (
  <span class={styles.keptTag} data-testid={props.testId}>
    {props.children}
  </span>
);
