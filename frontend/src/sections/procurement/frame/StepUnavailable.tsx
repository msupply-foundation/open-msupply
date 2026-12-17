import type { Component } from 'solid-js';
import { t } from '@/intl';
import { EmptyState } from '@/ui/elements/feedback/EmptyState';

// A stage tab whose stage has no screen yet: the registry's empty-state role
// with one neutral line.
// TO-DO: spec the copy for a step that is not available, or build the stages.
export const StepUnavailable: Component = () => (
  <EmptyState
    message={t('messages.tender-step-unavailable')}
    data-testid="tender-step-unavailable"
  />
);
