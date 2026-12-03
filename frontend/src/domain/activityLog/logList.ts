import { t } from '../../intl';
import type { ActivityLogFragment } from './activityLog.generated';
import type { LogFilter } from './logFilters';

// The pure parts of the activity log's ordering and of its list layout
// (`layout="list"`, a side panel), so they are unit-tested without the panel.

/**
 * The words a record can give its high-risk entries (a tender's are its quote
 * corrections).
 */
export type HighRiskWords = { filter: string; tag: string; none: string };

/**
 * The log's entries by datetime: newest first unless the vertical's spec asks
 * for oldest first. The server hands over the whole log oldest first, so this
 * reorders a complete set, not one page.
 */
export const orderLogRows = <T extends Pick<ActivityLogFragment, 'datetime'>>(
  rows: readonly T[],
  order: 'newest-first' | 'oldest-first' = 'newest-first'
): T[] => {
  const direction = order === 'oldest-first' ? 1 : -1;
  return [...rows].sort((a, b) =>
    a.datetime === b.datetime
      ? 0
      : direction * (a.datetime < b.datetime ? -1 : 1)
  );
};

/** The list's switch label and entry tag: the record's words or defaults. */
export const highRiskLabels = (
  words: HighRiskWords | undefined
): { filter: string; tag: string } => ({
  filter: words?.filter ?? t('label.high-risk-only'),
  tag: words?.tag ?? t('label.high-risk'),
});

/**
 * What the list shows with no entries to show: the record's own words when the
 * high-risk switch is on, the log's empty message otherwise.
 */
export const listEmptyMessage = (
  filter: LogFilter,
  words: HighRiskWords | undefined
): string =>
  filter.highRisk && words ? words.none : t('messages.no-log-entries');
