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
  datetime: string;
  /** The confirming user, for Confirmed only. */
  username?: string;
};

type HistoryNode = TenderFrameFragment['statusHistory'][number];

/**
 * The status history as the timeline lists it: each status reached with when,
 * newest first. A tie on the instant keeps the later lifecycle status first.
 * Only Confirmed carries its user.
 */
export const buildStatusHistory = (
  history: readonly HistoryNode[]
): StatusHistoryEntry[] =>
  history
    .map(node => ({
      status: node.status,
      datetime: node.datetime,
      ...(node.status === 'CONFIRMED' && node.user
        ? { username: node.user.username }
        : {}),
    }))
    .sort(
      (a, b) =>
        b.datetime.localeCompare(a.datetime) ||
        TENDER_STATUSES.indexOf(b.status) - TENDER_STATUSES.indexOf(a.status)
    );
