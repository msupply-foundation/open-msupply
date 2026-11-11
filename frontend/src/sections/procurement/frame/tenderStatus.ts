import { t, type LocaleKey } from '@/intl';
import type { TenderFrameFragment } from '../tender.generated';
import type { TenderStatus } from './tenderSteps';

// How the tender lifecycle is presented (spec/procurement rules § status
// lifecycle). The wire values are SCREAMING_CASE and never shown.

/** The statuses in lifecycle order. */
export const TENDER_STATUSES: readonly TenderStatus[] = [
  'PLANNING',
  'CONFIRMED',
  'ADVERTISED',
  'RESPONSES_RECEIVED',
  'EVALUATION',
  'NEGOTIATION_AND_AWARD',
  'FINALISED',
];

const STATUS_KEY: Record<TenderStatus, LocaleKey> = {
  PLANNING: 'label.planning',
  CONFIRMED: 'label.confirmed',
  ADVERTISED: 'label.advertised',
  RESPONSES_RECEIVED: 'label.responses-received',
  EVALUATION: 'label.evaluation',
  NEGOTIATION_AND_AWARD: 'label.negotiation-and-award',
  FINALISED: 'label.finalised',
};

export const tenderStatusLabel = (status: TenderStatus): string =>
  t(STATUS_KEY[status]);

/** The chip colour (a `--status-*` token): Finalised is the done tone. */
export const tenderStatusColour = (status: TenderStatus): string =>
  status === 'FINALISED'
    ? 'var(--status-finalised)'
    : status === 'PLANNING'
      ? 'var(--status-new)'
      : 'var(--status-allocated)';

export type StatusHistoryEntry = {
  status: TenderStatus;
  /** When the tender reached it; absent for a status not reached yet. */
  datetime?: string;
  /** The confirming user, for Confirmed only. */
  username?: string;
  /** The tender's status now. */
  current: boolean;
};

type HistoryNode = TenderFrameFragment['statusHistory'][number];

/**
 * The status history as the popover lists it: every status in lifecycle
 * order, each with when the tender reached it, or none for a status still to
 * come. A status recorded more than once shows its latest time. Only
 * Confirmed carries its user.
 */
export const buildStatusHistory = (
  history: readonly HistoryNode[],
  current: TenderStatus
): StatusHistoryEntry[] =>
  TENDER_STATUSES.map(status => {
    const reached = history
      .filter(node => node.status === status)
      .reduce<HistoryNode | undefined>(
        (latest, node) =>
          !latest || node.datetime.localeCompare(latest.datetime) > 0
            ? node
            : latest,
        undefined
      );
    return {
      status,
      current: status === current,
      ...(reached ? { datetime: reached.datetime } : {}),
      ...(status === 'CONFIRMED' && reached?.user
        ? { username: reached.user.username }
        : {}),
    };
  });
