import { t, type LocaleKey } from '@/intl';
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
  CONFIRMED: 'status.confirmed',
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
