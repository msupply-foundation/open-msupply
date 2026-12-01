import { createEffect, createSignal, onCleanup, type Accessor } from 'solid-js';
import type { TenderPage } from '../procurement/frame/TenderPageContext';
import type { TenderStatus } from '../procurement/frame/tenderSteps';
import {
  gapsStillListed,
  itemsDone,
  itemsStepFlag,
  nextSourceAction,
  pressNextSource,
  type ItemsGap,
} from './itemsList';

/**
 * The Items tab's gaps and its Next: Source (spec/procurement/items
 * ui-surface I1), as the tab runs them inside its owner:
 *
 * - `listed()`: whether the gaps are listed. They start listed when the tab
 *   is opened from the Confirm window (`arriving`) or when the Items step
 *   already carries a flag, and stay listed until they are all fixed.
 * - The Items step's flag, and whether its work is done, set on the page once
 *   the lines have loaded.
 * - Next: Source, set as the page footer's action for the Items step while
 *   the tab is open, and cleared when the tab closes. The first press with
 *   gaps lists them and stays (OMS-REG-PRCM-ITM-01.14); the next press, or a
 *   press with nothing to fix, calls `openSource` (-01.15).
 */
export const createItemsNextSource = (options: {
  page: Pick<
    TenderPage,
    'stepFlags' | 'setStepFlag' | 'setStepDone' | 'setNextAction'
  >;
  status: Accessor<TenderStatus>;
  loaded: Accessor<boolean>;
  gaps: Accessor<readonly ItemsGap[]>;
  selecting: Accessor<boolean>;
  arriving: boolean;
  openSource: () => void;
}): { listed: Accessor<boolean> } => {
  const { page } = options;
  const [listed, setListed] = createSignal(
    options.arriving || page.stepFlags().items !== undefined
  );
  createEffect(() => {
    if (!options.loaded()) return;
    const gaps = options.gaps();
    if (listed() && !gapsStillListed(listed(), gaps)) setListed(false);
    page.setStepFlag('items', itemsStepFlag(listed(), gaps));
    page.setStepDone('items', itemsDone(gaps));
  });

  const nextSource = () => {
    const press = pressNextSource(listed(), options.gaps());
    setListed(press.listed);
    if (press.open) options.openSource();
  };
  createEffect(() =>
    page.setNextAction(
      'items',
      nextSourceAction(options.status(), options.selecting(), nextSource)
    )
  );
  onCleanup(() => page.setNextAction('items', undefined));

  return { listed };
};
