import { Show, type Component } from 'solid-js';
import { t } from '@/intl';
import { ItemSearch } from '@/domain/item';
import { LabelledValue } from '@/ui/elements/typography/LabelledValue';
import type { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { itemText, type createLineWindow } from './lineWindow';

// What a read-only value with nothing in it reads as.
export const EMPTY = '—';

/**
 * A new line's item: the search while the tender is in Planning, and from
 * Confirmed on, the picked item as a read-only labelled value with no input
 * box, as the window's other locked fields are shown (spec/procurement
 * ui-surface S5; OMS-REG-PRCM-ITM-02.6).
 */
export const LineItem: Component<{
  storeId: string;
  focusTarget: ReturnType<typeof createFocusTarget>;
  state: Pick<
    ReturnType<typeof createLineWindow>,
    'busy' | 'fields' | 'item' | 'pickItem' | 'refusals'
  >;
}> = props => (
  <Show
    when={props.state.fields().item}
    fallback={
      <LabelledValue label={t('label.item')} variant="field">
        {itemText(props.state.item(), EMPTY)}
      </LabelledValue>
    }
  >
    <ItemSearch
      label={t('label.item')}
      storeId={props.storeId}
      width="full"
      placeholder={t('tender.items.item-search-placeholder')}
      focusTarget={props.focusTarget}
      clearable={false}
      disabled={props.state.busy()}
      error={props.state.refusals.item}
      value={props.state.item()?.id}
      selectedItem={props.state.item()}
      onSelect={item =>
        props.state.pickItem(
          item
            ? {
                id: item.id,
                code: item.code,
                name: item.name,
                unitName: item.unitName,
              }
            : undefined
        )
      }
    />
  </Show>
);
