import { For, Show, type Component } from 'solid-js';
import type { UploadFact } from './hsh';
import styles from './FactList.module.css';

/**
 * Labelled facts as the tenders prototype lists them in the Upload window
 * and the HSH stage page's dates card: a description list, the labels in a
 * 12rem column in the secondary text colour, the values beside them, and a
 * value's note (the days left) muted after it. `card` draws the stage page's
 * version: a white card sized to its content, the values semibold.
 */
export const FactList: Component<{
  facts: UploadFact[];
  card?: boolean;
  testId?: string;
}> = props => (
  <dl
    class={styles.facts}
    data-card={props.card ? '' : undefined}
    data-testid={props.testId}
  >
    <For each={props.facts}>
      {fact => (
        <div class={styles.fact} data-testid={fact.testId}>
          <dt>{fact.label}</dt>
          <dd>
            {fact.value}
            <Show when={fact.note}>
              {note => <span class={styles.note}> {note()}</span>}
            </Show>
          </dd>
        </div>
      )}
    </For>
  </dl>
);
