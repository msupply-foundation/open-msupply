import { createMemo, For, Show, type Component } from 'solid-js';
import { localisedDateTime, t } from '@/intl';
import { EMPTY_FIELD_VALUE } from '@/domain/customFields';
import { Popover } from '@/ui/elements/feedback/Popover';
import { StatusChip } from '@/ui/elements/feedback/StatusChip';
import type { TenderFrameFragment } from '../tender.generated';
import {
  buildStatusHistory,
  tenderStatusColour,
  tenderStatusLabel,
} from './tenderStatus';
import { stageFact, tenderFacts } from './tenderDetails';
import styles from './StatusHistory.module.css';

// The tender's status beside its title (spec S1 § header): a status badge
// whose popover lists the tender's details, then every status in lifecycle
// order with when the tender reached it, a dash for those not reached, the
// status now in bold, and for Confirmed the user who confirmed it. Beside the
// badge, the one detail that matters at this stage.
export const TenderStatusBadge: Component<{
  tender: TenderFrameFragment;
}> = props => (
  <span class={styles.status}>
    <Popover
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
    </Popover>
    <Show when={stageFact(props.tender, new Date())}>
      {fact => (
        <span class={styles.stageFact} data-testid="tender-stage-detail">
          {fact().label} {fact().value}
        </span>
      )}
    </Show>
  </span>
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
