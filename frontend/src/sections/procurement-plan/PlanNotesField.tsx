import { Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { EMPTY_FIELD_VALUE } from '@/domain/customFields';
import { TextArea } from '@/ui/elements/inputs/TextArea';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import { createCommitDraft } from './createCommitDraft';
import { fieldState, type PlanChange, type TenderPlan } from './planDetails';

export interface PlanNotesFieldProps {
  plan: TenderPlan;
  canMutate: boolean;
  /** The server's refusal of the last notes change, if any. */
  error: string | undefined;
  onChange: (change: PlanChange) => void;
}

/**
 * Notes, first in the Internal notes and documents card (spec/procurement/plan
 * ui-surface P1). No line under it: the card's "Your team only" badge says
 * suppliers don't see it. An input until the tender is finalised; what is
 * typed is saved when the box is left.
 */
export const PlanNotesField: Component<PlanNotesFieldProps> = props => {
  const notes = createCommitDraft(
    () => props.plan.notes ?? '',
    value => props.onChange({ field: 'notes', value })
  );
  return (
    <Show
      when={
        fieldState('notes', props.plan.status, props.canMutate) === 'editable'
      }
      fallback={
        <LabelledValue label={t('label.notes')}>
          {props.plan.notes || EMPTY_FIELD_VALUE}
        </LabelledValue>
      }
    >
      <TextArea
        label={t('label.notes')}
        rows={3}
        value={notes.draft()}
        error={props.error}
        data-testid="tender-plan-notes"
        onInput={e => notes.onInput(e.currentTarget.value)}
        onFocus={notes.onFocus}
        onBlur={notes.onBlur}
      />
    </Show>
  );
};
