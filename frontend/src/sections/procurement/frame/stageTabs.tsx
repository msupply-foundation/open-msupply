import type { Component } from 'solid-js';
import { EvaluateTab } from '../../procurement-evaluation/EvaluateTab';
import { ItemsTab } from '../../procurement-items/ItemsTab';
import { PlanTab } from '../../procurement-plan/PlanTab';
import { SourceTab } from '../../procurement-sourcing/SourceTab';
import { StepUnavailable } from './StepUnavailable';
import type { StepKey } from './tenderSteps';

/**
 * Each step's tab component, rendered in the page body when the step is open.
 * A stage tab reads the page through `useTenderPage()` and takes no props.
 * Stages without a screen show the unavailable-step empty state.
 */
export const STAGE_TABS: Record<StepKey, Component> = {
  plan: PlanTab,
  items: ItemsTab,
  source: SourceTab,
  evaluate: EvaluateTab,
  award: StepUnavailable,
  purchase: StepUnavailable,
};
