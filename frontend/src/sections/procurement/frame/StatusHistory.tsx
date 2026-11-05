import { For, Show, type Component } from 'solid-js';
import { localisedDateTime, t } from '@/intl';
import { Popover } from '@/ui/elements/feedback/Popover';
import { StatusChip } from '@/ui/elements/feedback/StatusChip';
import { Timeline, TimelineItem } from '@/ui/elements/display/Timeline';
import { Text } from '@/ui/elements/typography/Text';
import type { TenderFrameFragment } from '../tender.generated';
import {
  buildStatusHistory,
  tenderStatusColour,
  tenderStatusLabel,
} from './tenderStatus';

// The tender's status beside its title (spec S1 § header): a status badge
// whose popover holds the status history as a record timeline: each status
// reached with when, and for Confirmed the user who confirmed it.
export const TenderStatusBadge: Component<{
  tender: TenderFrameFragment;
}> = props => (
  <Popover
    placement="bottom-start"
    triggerLabel={t('label.status-history-for', {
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
    <Text variant="subtitle">{t('heading.status-history')}</Text>
    <Timeline testId="tender-status-history">
      <For each={buildStatusHistory(props.tender.statusHistory)}>
        {entry => (
          <TimelineItem>
            <Text>{tenderStatusLabel(entry.status)}</Text>
            <Text variant="bodySmall">{localisedDateTime(entry.datetime)}</Text>
            <Show when={entry.username}>
              {username => (
                <Text variant="bodySmall">
                  {t('label.confirmed-by-user', { user: username() })}
                </Text>
              )}
            </Show>
          </TimelineItem>
        )}
      </For>
    </Timeline>
  </Popover>
);
