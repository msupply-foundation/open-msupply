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
  /**
   * The id of the card's "Your team only" badge, which describes the box to
   * a screen reader in place of the line that used to sit under it.
   */
  describedBy: string;
  /**
   * Reports a change to save; resolves to whether it was kept. Always
   * `typed`: the box keeps what was typed when the save is refused
   * (PlanDetailsCardProps.onChange, `createCommitDraft`).
   */
  onChange: (change: PlanChange, typed: boolean) => Promise<boolean>;
}

/**
 * Notes, first in the Internal notes and documents card (spec/procurement/plan
 * ui-surface P1). No line under it: the card's "Your team only" badge says
 * suppliers don't see it, and describes the box (`aria-describedby`, beside a
 * save error's message). An input until the tender is finalised; what is
 * typed is saved when the box is left, and kept in the box when the save is
 * refused.
 */
export const PlanNotesField: Component<PlanNotesFieldProps> = props => {
  const notes = createCommitDraft(
    () => props.plan.notes ?? '',
    value => props.onChange({ field: 'notes', value }, true)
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
        aria-describedby={props.describedBy}
        data-testid="tender-plan-notes"
        onInput={e => notes.onInput(e.currentTarget.value)}
        onFocus={notes.onFocus}
        onBlur={notes.onBlur}
      />
    </Show>
  );
};
