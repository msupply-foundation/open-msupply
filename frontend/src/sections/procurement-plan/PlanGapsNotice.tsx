import { For, Show, type Component } from 'solid-js';
import { t, tAround } from '@/intl';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import {
  DEADLINE_FIELD,
  type PlanField,
  type PlanNotice,
} from './planDetails';

/**
 * The Plan tab's notice under the steps (plan ui-surface › moving on, core S1
 * › the page's notice): a light line, an amber triangle before the words
 * "Needed before you confirm: Incoterm, Bid deadline.", each missing detail a
 * link that puts the cursor in its field; a deadline before the advertisement
 * date is its own sentence, linked to the deadline.
 */
export const PlanGapsNotice: Component<{
  notice: PlanNotice;
  onFocus: (field: PlanField) => void;
}> = props => {
  const around = () => tAround('tender.plan.needed-note', 'missing');
  return (
    <Alert severity="warning" appearance="line" testId="tender-plan-gaps-note">
      <Show when={props.notice.missing.length > 0}>
        {around()[0]}
        <For each={props.notice.missing}>
          {(missing, index) => (
            <>
              {index() > 0 ? ', ' : ''}
              <InlineLinkButton
                onClick={() => props.onFocus(missing.field)}
                testId={`tender-plan-gap-link-${missing.field}`}
              >
                {missing.label}
              </InlineLinkButton>
            </>
          )}
        </For>
        {around()[1]}
      </Show>
      <Show when={props.notice.deadlineOrder}>
        {props.notice.missing.length > 0 ? ' ' : ''}
        <InlineLinkButton
          onClick={() => props.onFocus(DEADLINE_FIELD)}
          testId="tender-plan-gap-link-deadline-order"
        >
          {t('tender.plan.deadline-before-advertise')}
        </InlineLinkButton>
      </Show>
    </Alert>
  );
};
