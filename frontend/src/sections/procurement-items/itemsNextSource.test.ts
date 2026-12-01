import { describe, expect, it } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import {
  createNextActions,
  createStepFlags,
  createStepsDone,
} from '../procurement/frame/TenderPageContext';
import type { TabKey, TenderStatus } from '../procurement/frame/tenderSteps';
import type { ItemsGap } from './itemsList';
import { createItemsNextSource } from './itemsNextSource';

/*
 * The Items tab's Next: Source, run as ItemsTab runs it: the tab's
 * `createItemsNextSource` against the page's real Next actions and step
 * flags, inside an owner that is disposed when the tab closes.
 */

setDictionaries({ en: commonEn });
setLocale('en');

const INCOMPLETE: ItemsGap[] = [{ kind: 'incomplete', count: 1 }];

const itemsTab = (
  options: {
    gaps?: ItemsGap[];
    status?: TenderStatus;
    arriving?: boolean;
  } = {}
) => {
  const [gaps, setGaps] = createSignal<readonly ItemsGap[]>(options.gaps ?? []);
  const [status, setStatus] = createSignal<TenderStatus>(
    options.status ?? 'PLANNING'
  );
  const [selecting, setSelecting] = createSignal(false);
  const opened: string[] = [];
  const { stepFlags, setStepFlag } = createStepFlags();
  const { stepsDone, setStepDone } = createStepsDone();
  const { setNextAction, nextAction } = createNextActions();
  const { dispose, listed } = createRoot(dispose => ({
    dispose,
    ...createItemsNextSource({
      page: { stepFlags, setStepFlag, setStepDone, setNextAction },
      status,
      loaded: () => true,
      gaps,
      selecting,
      arriving: options.arriving ?? false,
      openSource: () => opened.push('source'),
    }),
  }));
  const press = () => nextAction('items')?.onPress();
  return {
    dispose,
    listed,
    opened,
    nextAction,
    stepFlags,
    stepsDone,
    press,
    setGaps,
    setStatus,
    setSelecting,
  };
};

describe("Next: Source is the page footer's action on the Items tab", () => {
  it('is set for the Items step under its test id', () => {
    const tab = itemsTab();
    expect(tab.nextAction('items')).toMatchObject({
      label: 'Next: Source',
      testId: 'tender-items-next-source',
    });
    tab.dispose();
  });

  it('is not in the footer of another tab', () => {
    const tab = itemsTab();
    const others: TabKey[] = ['summary', 'plan', 'source', 'evaluate'];
    for (const other of others) expect(tab.nextAction(other)).toBeUndefined();
    tab.dispose();
  });

  it('gives way to the bulk-action bar while lines are selected', () => {
    const tab = itemsTab();
    tab.setSelecting(true);
    expect(tab.nextAction('items')).toBeUndefined();
    tab.setSelecting(false);
    expect(tab.nextAction('items')?.testId).toBe('tender-items-next-source');
    tab.dispose();
  });

  it('is gone once the tender is confirmed', () => {
    const tab = itemsTab();
    tab.setStatus('CONFIRMED');
    expect(tab.nextAction('items')).toBeUndefined();
    tab.dispose();
  });

  it('is cleared when the tab closes', () => {
    const tab = itemsTab();
    tab.dispose();
    expect(tab.nextAction('items')).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-01.14 the first Next: Source with gaps stays and lists them', () => {
  it('lists the gaps and flags the Items step on the first press, and opens nothing', () => {
    const tab = itemsTab({ gaps: INCOMPLETE });
    expect(tab.listed()).toBe(false);
    expect(tab.stepFlags().items).toBeUndefined();
    tab.press();
    expect(tab.listed()).toBe(true);
    expect(tab.stepFlags().items).toEqual({
      count: 1,
      note: '1 item is missing a total quantity',
    });
    expect(tab.opened).toEqual([]);
    tab.dispose();
  });

  it('lists the gaps straight away when the tab is opened from the Confirm window', () => {
    const tab = itemsTab({ gaps: INCOMPLETE, arriving: true });
    expect(tab.listed()).toBe(true);
    expect(tab.stepFlags().items).toEqual({
      count: 1,
      note: '1 item is missing a total quantity',
    });
    tab.dispose();
  });

  it('stops listing them, and clears the flag, once they are all fixed', () => {
    const tab = itemsTab({ gaps: INCOMPLETE });
    tab.press();
    tab.setGaps([]);
    expect(tab.listed()).toBe(false);
    expect(tab.stepFlags().items).toBeUndefined();
    tab.dispose();
  });
});

describe('S1 the Items step is ticked while planning once its work is done', () => {
  it('is done with items and none missing anything, and not done while a line is', () => {
    const tab = itemsTab({ gaps: INCOMPLETE });
    expect(tab.stepsDone().items).toBe(false);
    tab.setGaps([]);
    expect(tab.stepsDone().items).toBe(true);
    tab.setGaps([{ kind: 'noLines' }]);
    expect(tab.stepsDone().items).toBe(false);
    tab.dispose();
  });
});

describe('OMS-REG-PRCM-ITM-01.15 a second Next: Source opens the Source tab', () => {
  it('opens the Source tab on the second press of the footer action', () => {
    const tab = itemsTab({ gaps: INCOMPLETE });
    tab.press();
    tab.press();
    expect(tab.opened).toEqual(['source']);
    tab.dispose();
  });

  it('opens the Source tab on the first press when nothing holds up confirming', () => {
    const tab = itemsTab();
    tab.press();
    expect(tab.opened).toEqual(['source']);
    tab.dispose();
  });
});
