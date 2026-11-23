import { For, Show, type Component, type JSX } from 'solid-js';
import { listSeparators, t, tAround } from '@/intl';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import { DEADLINE_FIELD, type PlanField, type PlanNotice } from './planDetails';

/**
 * The Plan tab's notice under the steps (plan ui-surface › moving on, core S1
 * › the page's notice): a light line, an amber triangle before the words
 * "Needed before you confirm: Incoterm, Bid deadline.", each missing detail a
 * link to fix it; a deadline before the advertisement date is its own
 * sentence, linked to the deadline. A Description or Method link opens the
 * Edit tender window, the others put the cursor in their field.
 *
 * For a user who may not change the tender every detail is a read-only value,
 * so there is nothing to go to: the names are plain text, not links.
 */
export const PlanGapsNotice: Component<{
  notice: PlanNotice;
  /** Whether the names are links: the user may change the tender. */
  linked: boolean;
  onFix: (field: PlanField) => void;
}> = props => {
  const around = () => tAround('tender.plan.needed-note', 'missing');
  const name = (
    field: PlanField,
    testId: string,
    label: JSX.Element
  ): JSX.Element => (
    <Show when={props.linked} fallback={label}>
      <InlineLinkButton onClick={() => props.onFix(field)} testId={testId}>
        {label}
      </InlineLinkButton>
    </Show>
  );
  return (
    <Alert severity="warning" appearance="line" testId="tender-plan-gaps-note">
      <Show when={props.notice.missing.length > 0}>
        {around()[0]}
        <For each={props.notice.missing}>
          {(missing, index) => (
            <>
              {listSeparators(props.notice.missing.length)[index()]}
              {name(
                missing.field,
                `tender-plan-gap-link-${missing.field}`,
                missing.label
              )}
            </>
          )}
        </For>
        {around()[1]}
      </Show>
      <Show when={props.notice.deadlineOrder}>
        {props.notice.missing.length > 0 ? ' ' : ''}
        {name(
          DEADLINE_FIELD,
          'tender-plan-gap-link-deadline-order',
          t('tender.plan.deadline-before-advertise')
        )}
      </Show>
    </Alert>
  );
};
