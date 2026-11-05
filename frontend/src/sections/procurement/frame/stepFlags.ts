import type { StepMark } from '@/ui/elements/tabs/Tabs';
import type { StepFlag } from './TenderPageContext';
import type { TenderStatus } from './tenderSteps';

/** A flag shows during Planning only (before the tender is confirmed). */
export const visibleFlag = (
  flag: StepFlag | undefined,
  status: TenderStatus
): StepFlag | undefined => (status === 'PLANNING' ? flag : undefined);

/** The step tab's definition: its mark, and the flag's words as its note. */
export const stepDef = (
  mark: StepMark,
  flag: StepFlag | undefined
): { mark: StepMark; attention?: string } =>
  flag ? { mark, attention: flag.note ?? String(flag.count) } : { mark };
