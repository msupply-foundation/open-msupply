import { For, Show, type Component } from 'solid-js';
import { listSeparators, tAround } from '@/intl';
import { InlineLinkButton } from '@/ui/elements/buttons/InlineLinkButton';
import { Alert } from '@/ui/elements/feedback/Alert';
import { neededGapText, type ItemsGap } from './itemsList';

/**
 * The Items tab's notice under the steps (items ui-surface › moving on, core
 * S1 › the page's notice): a light line, an amber triangle before "Needed
 * before you confirm: 1 item is missing a total quantity.", as Plan's reads.
 * Each gap is a link where there is something to go to: the incomplete lines
 * (shown on their own, the line opened when there is one, as the Review and
 * confirm window's Items link does), or Add item when there are none and the
 * user can add one.
 */
export const ItemsGapsNotice: Component<{
  gaps: readonly ItemsGap[];
  canAdd: boolean;
  onShowIncomplete: () => void;
  onAddItem: () => void;
}> = props => {
  const around = () => tAround('tender.items.needed-note', 'gaps');
  const action = (gap: ItemsGap) =>
    gap.kind === 'incomplete'
      ? props.onShowIncomplete
      : props.canAdd
        ? props.onAddItem
        : undefined;
  return (
    <Alert severity="warning" appearance="line" testId="tender-items-gaps">
      {around()[0]}
      <For each={props.gaps}>
        {(gap, index) => (
          <>
            {listSeparators(props.gaps.length)[index()]}
            <Show when={action(gap)} fallback={neededGapText(gap)}>
              {onClick => (
                <InlineLinkButton
                  onClick={() => onClick()()}
                  testId={`tender-items-gap-link-${gap.kind === 'incomplete' ? 'incomplete' : 'no-items'}`}
                >
                  {neededGapText(gap)}
                </InlineLinkButton>
              )}
            </Show>
          </>
        )}
      </For>
      {around()[1]}
    </Alert>
  );
};
