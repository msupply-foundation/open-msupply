import styles from './Tag.module.css';

export interface TagProps {
  /** The kind, as a word — "RFT", "Competitive". Already translated. */
  label: string;
  /**
   * Any CSS colour — in practice always a token (colour literals live only in
   * tokens.css), tinted via `color-mix` into the background. One per kind of
   * tag, so the kind is learned, and none a colour the record's statuses use,
   * so no tag reads as a second status.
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
