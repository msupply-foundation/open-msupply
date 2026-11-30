import { Show } from 'solid-js';
import type { JSX } from 'solid-js';
import styles from './StatusBadge.module.css';

/*
 * Row-status badge — the inline word chip beside a record's name marking a
 * line state (ui-standards § table interaction: "Near expiry", "Expired",
 * "On hold", "Unallocated"…), or a field's state beside its label ("Your
 * team only", with a lock). Hand-rolled: one <span> + CSS, no interaction
 * contract to buy.
 *
 * Meaning is the LABEL text (WCAG 1.4.1 — never colour alone); the tone only
 * escalates it and the optional icon reinforces it. `outline` is the
 * not-yet-filled look (dashed border, no fill — the Unallocated state).
 * `labelTone="body"` keeps the tone's tint but sets the label in the normal
 * text colour, for a tone that groups rather than escalates (the tender Plan
 * tab's amber "Suppliers see these" beside the grey "Your team only").
 * Distinct roles: Badge is the tiny count pill riding a host; StatusChip is
 * the record-status table cell; THIS is the inline line-state word.
 */
export interface StatusBadgeProps {
  /** The state, as a word — "On hold", "Expired"… Already translated. */
  label: string;
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'error';
  /** 'solid' (default) = tone-tinted fill; 'outline' = dashed border, no fill. */
  appearance?: 'solid' | 'outline';
  /**
   * The label's colour. 'tone' (default) mixes the tone into the text, as the
   * fill does; 'body' keeps the label in the normal text colour over the
   * tone's tint — for a tone that groups badges (who sees something) rather
   * than escalating a state. Any tone; the neutral tone's label is already
   * the body colour.
   */
  labelTone?: 'tone' | 'body';
  /** Optional marker icon, decorative (the label carries the meaning). */
  icon?: JSX.Element;
  class?: string;
  /** Test hook (e2e/TESTIDS.md) — a caller naming the state it renders. */
  testId?: string;
}

/** `data-label-tone`, which the stylesheet keys the body-coloured label off:
 * absent by default, so the tone's own label colour applies. */
export const labelToneAttribute = (
  labelTone: StatusBadgeProps['labelTone']
): 'body' | undefined => (labelTone === 'body' ? 'body' : undefined);

export const StatusBadge = (props: StatusBadgeProps) => (
  <span
    class={props.class ? `${styles.badge} ${props.class}` : styles.badge}
    data-tone={props.tone ?? 'neutral'}
    data-appearance={props.appearance ?? 'solid'}
    data-label-tone={labelToneAttribute(props.labelTone)}
    data-testid={props.testId}
  >
    <Show when={props.icon}>
      {icon => (
        <span class={styles.icon} aria-hidden="true">
          {icon()}
        </span>
      )}
    </Show>
    {props.label}
  </span>
);
