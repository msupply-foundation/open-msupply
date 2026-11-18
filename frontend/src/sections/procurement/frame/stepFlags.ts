import { t } from '@/intl';
import type { StepMark } from '@/ui/elements/tabs/Tabs';
import type { StepFlag } from './TenderPageContext';
import type { TenderStatus } from './tenderSteps';

/** A flag shows during Planning only (before the tender is confirmed). */
export const visibleFlag = (
  flag: StepFlag | undefined,
  status: TenderStatus
): StepFlag | undefined => (status === 'PLANNING' ? flag : undefined);

/**
 * A step's work is done ahead of its status only while the tender is planned:
 * from Confirmed on, the steps before its stage are done, by their mark.
 */
export const finishedStep = (
  done: boolean | undefined,
  status: TenderStatus
): boolean => status === 'PLANNING' && done === true;

/**
 * The step tab's definition: its mark, whether its work is done, and a
 * flag's words as its note, shown on the strip as "· incomplete".
 */
export const stepDef = (
  mark: StepMark,
  flag: StepFlag | undefined,
  finished = false
): {
  mark: StepMark;
  finished?: boolean;
  attention?: string;
  attentionLabel?: string;
} => ({
  mark,
  ...(finished ? { finished } : {}),
  ...(flag
    ? {
        attention: flag.note ?? String(flag.count),
        attentionLabel: t('tender.steps.incomplete'),
      }
    : {}),
});
