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
 * Two tones carry no severity: `info`, a standing classification (the Cook
 * Islands "Priority"), and `external`, what leaves your team (the tender Plan
 * tab's "Suppliers see these", beside the neutral "Your team only"), whose
 * label stays in the normal text colour over its tint.
 * Distinct roles: Badge is the tiny count pill riding a host; StatusChip is
 * the record-status table cell; THIS is the inline line-state word.
 */
export interface StatusBadgeProps {
  /** The state, as a word — "On hold", "Expired"… Already translated. */
  label: string;
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'error' | 'external';
  /** 'solid' (default) = tone-tinted fill; 'outline' = dashed border, no fill. */
  appearance?: 'solid' | 'outline';
  /** Optional marker icon, decorative (the label carries the meaning). */
  icon?: JSX.Element;
  class?: string;
  /** Test hook (e2e/TESTIDS.md) — a caller naming the state it renders. */
  testId?: string;
}

export const StatusBadge = (props: StatusBadgeProps) => (
  <span
    class={props.class ? `${styles.badge} ${props.class}` : styles.badge}
    data-tone={props.tone ?? 'neutral'}
    data-appearance={props.appearance ?? 'solid'}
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
