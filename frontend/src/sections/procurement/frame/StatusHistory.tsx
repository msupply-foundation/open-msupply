import { createMemo, For, Show, type Component } from 'solid-js';
import { localisedDateTime, t } from '@/intl';
import { EMPTY_FIELD_VALUE } from '@/domain/customFields';
import { Button } from '@/ui/elements/buttons/Button';
import { Popover } from '@/ui/elements/feedback/Popover';
import { StatusChip } from '@/ui/elements/feedback/StatusChip';
import type { TenderFrameFragment } from '../tender.generated';
import {
  buildStatusHistory,
  tenderStatusColour,
  tenderStatusLabel,
} from './tenderStatus';
import { tenderFacts } from './tenderDetails';
import styles from './StatusHistory.module.css';

// The tender's status beside its title (spec S1 § header): a status badge
// whose popover lists the tender's details, then every status in lifecycle
// order with when the tender reached it, a dash for those not reached, the
// status now in bold, and for Confirmed the user who confirmed it. Under the
// history, for a user who can view the log, View the full log opens it (S3).
export const TenderStatusBadge: Component<{
  tender: TenderFrameFragment;
  onViewLog?: () => void;
}> = props => (
  <Popover
    // Picking View the full log closes the popover; the rest of it is text.
    closeOnClickInside
    placement="bottom-start"
    triggerLabel={t('label.tender-details-and-status-for', {
      status: tenderStatusLabel(props.tender.status),
    })}
    triggerTestId="tender-status-badge"
    trigger={
      <StatusChip
        label={tenderStatusLabel(props.tender.status)}
        colour={tenderStatusColour(props.tender.status)}
      />
    }
  >
    <TenderDetails tender={props.tender} />
    <StatusHistory tender={props.tender} />
    <Show when={props.onViewLog}>
      {onViewLog => (
        <div class={styles.more}>
          <Button
            variant="ghost"
            size="small"
            data-testid="tender-view-full-log"
            onClick={() => onViewLog()()}
          >
            {t('tender.log.view-full-log')}
          </Button>
        </div>
      )}
    </Show>
  </Popover>
);

// The tender's details, each only when it has a value, as a label and its
// value. Nothing while the tender has none.
const TenderDetails: Component<{ tender: TenderFrameFragment }> = props => {
  const facts = createMemo(() => tenderFacts(props.tender, new Date()));
  return (
    <Show when={facts().length}>
      <div class={styles.history}>
        <p class={styles.title}>{t('heading.tender-details')}</p>
        <ul class={styles.list} data-testid="tender-details">
          <For each={facts()}>
            {fact => (
              <li class={styles.row}>
                <span class={styles.label}>{fact.label}</span>
                <span class={styles.value}>{fact.value}</span>
              </li>
            )}
          </For>
        </ul>
      </div>
    </Show>
  );
};

const StatusHistory: Component<{ tender: TenderFrameFragment }> = props => (
  <div class={styles.history}>
    <p class={styles.title}>{t('heading.status-history')}</p>
    <ol class={styles.list} data-testid="tender-status-history">
      <For
        each={buildStatusHistory(
          props.tender.statusHistory,
          props.tender.status
        )}
      >
        {entry => (
          <li
            class={styles.row}
            data-current={entry.current || undefined}
            aria-current={entry.current ? 'step' : undefined}
          >
            <span>{tenderStatusLabel(entry.status)}</span>
            <span class={styles.when}>
              {entry.datetime
                ? localisedDateTime(entry.datetime)
                : EMPTY_FIELD_VALUE}
              <Show when={entry.username}>
                {username => (
                  <span class={styles.user}>
                    {t('label.confirmed-by-user', { user: username() })}
                  </span>
                )}
              </Show>
            </span>
          </li>
        )}
      </For>
    </ol>
  </div>
);
