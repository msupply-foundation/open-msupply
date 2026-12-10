import { t } from '../../intl';
import { todayCalendarDate } from '../../intl/calendarDate';
import type { FieldError } from '../../ui/layout/Form/formValidation';

/*
 * A patient's dates after today can't be saved. The date picker's `max` stops
 * one being picked or typed, but not one that arrives another way: from the
 * patient search, or already on the record. The rule carries a message, so it
 * shows as soon as the date is there.
 */

const isFuture = (date: string | null | undefined): boolean =>
  !!date && date > todayCalendarDate();

/** OMS-REG-DIS-01.91, DIS-02 `.67`. */
export const futureDobError = (dob: string | null | undefined): FieldError => ({
  id: 'dateOfBirth',
  label: t('label.date-of-birth'),
  failed: isFuture(dob),
  message: t('error.date-in-future'),
});
