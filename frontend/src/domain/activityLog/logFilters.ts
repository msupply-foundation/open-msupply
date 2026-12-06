import type { ActivityLogFragment } from './activityLog.generated';

// The two filters a record's Log tab can offer (spec/procurement ui-surface
// S3): entries for chosen events, and high-risk entries only. The shape is a
// FilterBar filter object: a key present as `null` is a chip added but empty.

type Log = Pick<ActivityLogFragment, 'type' | 'isHighRisk'>;

export type LogFilter = {
  /** Show only entries for these events. */
  events?: ActivityLogFragment['type'][] | null;
  /** Show only entries whose event is high risk. */
  highRisk?: boolean | null;
};

/** The events that occur in the log, once each, in first-seen order. */
export const eventsInLog = (
  rows: readonly Pick<ActivityLogFragment, 'type'>[]
): ActivityLogFragment['type'][] => [...new Set(rows.map(row => row.type))];

/** The rows the filter keeps. An empty chip filters nothing. */
export const filterLogRows = <T extends Log>(
  rows: readonly T[],
  filter: LogFilter
): T[] => {
  const events = filter.events ?? [];
  return rows.filter(
    row =>
      (events.length === 0 || events.includes(row.type)) &&
      (filter.highRisk !== true || row.isHighRisk)
  );
};
