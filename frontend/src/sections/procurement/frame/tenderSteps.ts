import type { LocaleKey } from '@/intl';
import type { StepMark } from '@/ui/elements/tabs/Tabs';
import type { TenderFrameFragment } from '../tender.generated';

// The tender page's tabs and steps (spec/procurement ui-surface S1 § steps and
// tabs). Pure, so the status table, the marks, the opening tab and the Log
// gate are unit-tested without the screen. The log is not a tab: it opens in
// the side panel from the header's Log button (S3).

export type TenderStatus = TenderFrameFragment['status'];

/** The six steps, in order. Each is a stage's tab. */
export const STEP_KEYS = [
  'plan',
  'items',
  'source',
  'evaluate',
  'award',
  'purchase',
] as const;
export type StepKey = (typeof STEP_KEYS)[number];

/** Each step's tab label. */
export const STEP_LABEL_KEY: Record<StepKey, LocaleKey> = {
  plan: 'label.plan',
  items: 'label.items',
  source: 'label.source',
  evaluate: 'label.evaluate',
  award: 'label.award',
  purchase: 'label.purchase',
};

/** Every tab key: Summary first, then the steps. The `?tab=` values. */
export type TabKey = 'summary' | StepKey;
export const TAB_KEYS: readonly TabKey[] = ['summary', ...STEP_KEYS];

// The step under way at each status. Finalised has none: the tender is done.
//
// ⚠️ VERIFY (spec/procurement/ui-surface.md S1): at Negotiation & Award both
// Award and Purchase are under way, because the status is reached when the
// first purchase order is confirmed. Which one is current is not decided; the
// spec's table says Award.
const CURRENT_STEP: Record<TenderStatus, StepKey | undefined> = {
  PLANNING: 'plan',
  CONFIRMED: 'source',
  ADVERTISED: 'source',
  RESPONSES_RECEIVED: 'source',
  EVALUATION: 'evaluate',
  NEGOTIATION_AND_AWARD: 'award',
  FINALISED: undefined,
};

export const currentStep = (status: TenderStatus): StepKey | undefined =>
  CURRENT_STEP[status];

/** Done before the current step, current at it, not started after it. */
export const stepMark = (step: StepKey, status: TenderStatus): StepMark => {
  const current = CURRENT_STEP[status];
  if (current === undefined) return 'done';
  const here = STEP_KEYS.indexOf(step);
  const now = STEP_KEYS.indexOf(current);
  if (here < now) return 'done';
  return here === now ? 'current' : 'notStarted';
};

/** The tab a tender opens on: its current step, Summary once finalised. */
export const openingTab = (status: TenderStatus): TabKey =>
  CURRENT_STEP[status] ?? 'summary';

/**
 * The Log button, and the status popover's View the full log, are shown only
 * to a user who can view the log.
 */
export const showsLog = (canViewLog: boolean): boolean => canViewLog;

/**
 * The tab to show for the `?tab=` value: the value itself when it names a
 * tab, otherwise the opening tab (no value, or an unknown one, such as `log`
 * from when the log was a tab).
 */
export const resolveTab = (
  param: string | undefined,
  status: TenderStatus
): TabKey => TAB_KEYS.find(key => key === param) ?? openingTab(status);

/**
 * The address after a tab is picked on the stepper: the tab, without the
 * Confirm window's `gaps` flag. Only a gap's link opens a tab with its gaps
 * listed (`?gaps=1`); a tab picked afterwards opens as usual.
 */
export const tabSearch = (tab: string): { tab: string; gaps: undefined } => ({
  tab,
  gaps: undefined,
});
