import styles from './Tag.module.css';

export interface TagProps {
  /** The kind, as a word — "RFT", "Competitive". Already translated. */
  label: string;
  /**
   * A `--tag-*` token (`var(--tag-violet)`), tinted via `color-mix` into the
   * background — never a `--status-*` token, so no tag reads as a second
   * status. One per kind of tag, so the kind is learned.
   */
  colour: string;
  class?: string;
  /** Test hook (e2e/TESTIDS.md). */
  testId?: string;
}

/*
 * Tag — what kind of record this is (a tender's method, its sourcing), beside
 * the record's status. StatusChip's tinted pill without the dot, so only the
 * status reads as a status. Hand-rolled: one <span> + CSS, no interaction
 * contract to buy. The label carries the meaning; the colour only groups tags
 * of one kind, never meaning alone.
 */
export const Tag = (props: TagProps) => (
  <span
    class={props.class ? `${styles.tag} ${props.class}` : styles.tag}
    style={{ '--tag-colour': props.colour }}
    data-testid={props.testId}
  >
    {props.label}
  </span>
);
