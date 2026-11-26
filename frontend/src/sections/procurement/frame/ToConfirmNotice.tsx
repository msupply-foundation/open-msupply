import { For, Show, type Component } from 'solid-js';
import { listSeparators } from '@/intl';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import {
  toConfirmWords,
  type ToConfirmContent,
  type ToConfirmGap,
} from './toConfirm';

const GapWords: Component<{ gap: ToConfirmGap }> = props => (
  <Show when={props.gap.onFix} fallback={props.gap.text}>
    {onFix => (
      <InlineLinkButton onClick={() => onFix()()} testId={props.gap.testId}>
        {props.gap.text}
      </InlineLinkButton>
    )}
  </Show>
);

/**
 * What a planned tender's page still needs before it can be confirmed (core
 * ui-surface › the page's notice), as the tenders prototype draws it on Plan,
 * Items and Source: a compact warning alert at the top of the page, sized to
 * its words, its label in bold, each gap a link to where it is fixed. A
 * warning, not an error: these only hold up confirming.
 */
export const ToConfirmNotice: Component<
  ToConfirmContent & { class?: string; testId: string }
> = props => {
  const words = () => toConfirmWords(props.sentence);
  return (
    <Alert severity="warning" compact class={props.class} testId={props.testId}>
      {words().before}
      <Show when={words().lead}>
        <strong>{words().lead}</strong>
      </Show>
      {words().rest}
      <For each={props.gaps}>
        {(gap, index) => (
          <>
            {listSeparators(props.gaps.length)[index()]}
            <GapWords gap={gap} />
          </>
        )}
      </For>
      {words().tail}
      <Show when={props.after}>
        {after => (
          <>
            {' '}
            <GapWords gap={after()} />
          </>
        )}
      </Show>
    </Alert>
  );
};
