import { Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { InfoTooltip } from '@/ui/elements/feedback/InfoTooltip';
import { AlertCircleIcon, CheckIcon } from '@/ui/icons';
import { createSaveAnnouncement, type SaveState } from './saveTracker';
import styles from './SaveStatus.module.css';

/**
 * The tender header's save status (spec/procurement ui-surface S1 › header ›
 * save status), first in the header's buttons, left of Export/Print: a green
 * tick and "Saved", a spinner and "Saving…" while a change goes in, or "Not
 * saved" in the error colour, with what to do behind its info mark. Text, not
 * a chip: a chip read as a second status.
 *
 * Every state is laid in the same grid cell, the shown one visible, so the
 * status is as wide as its longest words in every state and the header never
 * moves as it changes. Below laptop width only the marks show; the words are
 * still read out.
 *
 * A screen reader hears each save's outcome from a polite live region of its
 * own (`createSaveAnnouncement`), not from the visible words, so a save is
 * heard once, and the "Saved" a tender opens with not at all, even when the
 * page moves to it from another tender.
 */
export const SaveStatus: Component<{
  state: SaveState;
  /** Changes as the page moves to another tender (`SaveTracker.resets`). */
  resets: number;
}> = props => {
  const announced = createSaveAnnouncement(
    () => props.state,
    () => props.resets
  );
  const words: Record<SaveState, () => string> = {
    saving: () => t('saving'),
    saved: () => t('messages.saved'),
    failed: () =>
      `${t('tender.save-status.not-saved')}. ${t('tender.save-status.not-saved-help')}`,
  };
  return (
    <span
      class={styles.status}
      data-state={props.state}
      data-testid="tender-save-status"
    >
      <span class={styles.state} data-shown={props.state === 'saved'}>
        <span class={styles.tick} aria-hidden="true">
          <CheckIcon />
        </span>
        <span class={styles.text}>{t('messages.saved')}</span>
      </span>
      <span class={styles.state} data-shown={props.state === 'saving'}>
        <span class={styles.mark} aria-hidden="true">
          <Spinner sizeRem={0.875} />
        </span>
        <span class={styles.text}>{t('saving')}</span>
      </span>
      <span class={styles.state} data-shown={props.state === 'failed'}>
        <span class={styles.mark} aria-hidden="true">
          <AlertCircleIcon />
        </span>
        <span class={styles.text}>{t('tender.save-status.not-saved')}</span>
        {/* In every state, so its width is held; like the rest of a hidden
            state it can't be seen, reached or pressed until Not saved. */}
        <InfoTooltip
          text={t('tender.save-status.not-saved-help')}
          label={t('tender.save-status.not-saved-help-label')}
          placement="bottom"
          triggerTestId="tender-save-status-help"
        />
      </span>
      <span class={styles.announcer} role="status" aria-live="polite">
        <Show when={announced()}>{said => words[said()]()}</Show>
      </span>
    </span>
  );
};
