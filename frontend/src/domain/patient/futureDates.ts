import { t } from '../../intl';
import { todayCalendarDate } from '../../intl/calendarDate';
import type { FieldError } from '../../ui/layout/Form/formValidation';

/*
 * A patient's dates after today can't be saved. The date pickers' `max` stops
 * one being picked or typed, but not one that arrives another way: from the
 * patient search, or already on the record. Each rule carries a message, so it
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

/**
 * DIS-02 `.68`. Only while the patient is marked deceased: otherwise the field
 * isn't shown and no date of death is saved.
 */
export const futureDodError = (
  isDeceased: boolean,
  dod: string | null | undefined
): FieldError => ({
  id: 'dateOfDeath',
  label: t('label.date-of-death'),
  failed: isDeceased && isFuture(dod),
  message: t('error.date-in-future'),
});
