import type { LocaleKey } from '@/intl';
import type { StepMark } from '@/ui/elements/tabs/Tabs';
import type { TenderFrameFragment } from '../tender.generated';

// The tender page's tabs and steps (spec/procurement ui-surface S1 § steps and
// tabs). Pure, so the status table, the marks, the opening tab and the Log
// gate are unit-tested without the screen.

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

/** Every tab key: Summary first, the steps, Log last. The `?tab=` values. */
export type TabKey = 'summary' | StepKey | 'log';
export const TAB_KEYS: readonly TabKey[] = ['summary', ...STEP_KEYS, 'log'];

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

/** The Log tab is shown only to a user who can view the log. */
export const showsLogTab = (canViewLog: boolean): boolean => canViewLog;

/**
 * The tab to show for the `?tab=` value: the value itself when it names a tab
 * the user can see, otherwise the opening tab (no value, an unknown one, or
 * Log without the permission).
 */
export const resolveTab = (
  param: string | undefined,
  status: TenderStatus,
  canViewLog: boolean
): TabKey => {
  const tab = TAB_KEYS.find(key => key === param);
  if (tab === undefined) return openingTab(status);
  if (tab === 'log' && !showsLogTab(canViewLog)) return openingTab(status);
  return tab;
};

/**
 * The address after a tab is picked on the stepper: the tab, without the
 * Confirm window's `gaps` flag. Only a gap's link opens a tab with its gaps
 * listed (`?gaps=1`); a tab picked afterwards opens as usual.
 */
export const tabSearch = (
  tab: string
): { tab: string; gaps: undefined } => ({ tab, gaps: undefined });
