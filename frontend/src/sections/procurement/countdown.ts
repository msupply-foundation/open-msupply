import { t, tPlural } from '@/intl';

// How far off a tender's deadline is, in calendar days: the Source tab's
// dates card and the Evaluate tab's closing time both count it this way.

/** Whole calendar days from `now` to `deadline`, in the user's time zone. */
export const daysUntil = (deadline: Date, now: Date): number => {
  const day = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(deadline) - day(now)) / 86_400_000);
};

/** "in 51 days", "tomorrow", "today": counted as the header counts. */
export const countdown = (days: number): string =>
  days <= 0
    ? t('tender.sourcing.countdown-today')
    : days === 1
      ? t('tender.sourcing.countdown-tomorrow')
      : tPlural('tender.sourcing.countdown-days', days);
