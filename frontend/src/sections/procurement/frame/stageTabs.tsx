import type { Component } from 'solid-js';
import { PlanTab } from '../../procurement-plan/PlanTab';
import { StepUnavailable } from './StepUnavailable';
import type { StepKey } from './tenderSteps';

/**
 * Each step's tab component, rendered in the page body when the step is open.
 * A stage tab reads the page through `useTenderPage()` and takes no props.
 * Stages without a screen show the unavailable-step empty state.
 */
export const STAGE_TABS: Record<StepKey, Component> = {
  plan: PlanTab,
  items: StepUnavailable,
  source: StepUnavailable,
  evaluate: StepUnavailable,
  award: StepUnavailable,
  purchase: StepUnavailable,
};
