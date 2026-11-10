import { describe, expect, it } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import { createNextActions } from './TenderPageContext';
import type { TabKey, TenderStatus } from './tenderSteps';
import {
  nextSourceAction,
  pressNextSource,
  type ItemsGap,
} from '../../procurement-items/itemsList';

/*
 * The tender page's footer holds the open tab's Next action
 * (`TenderPageFooter` renders `nextAction(open tab)`). The Items tab sets
 * Next: Source there under its test id, and it keeps its two presses: the
 * first with gaps lists them and stays (OMS-REG-PRCM-ITM-01.14), the next
 * opens the Source tab (-01.15).
 */

setDictionaries({ en: commonEn });
setLocale('en');

/**
 * The page and the Items tab as ItemsTab wires them: the tab sets Next: Source
 * for its step, and a press runs the two-press rule against the tab's gaps.
 */
const itemsPage = (gaps: ItemsGap[], status: TenderStatus = 'PLANNING') => {
  const state = { listed: false };
  const opened: string[] = [];
  const { setNextAction, nextAction } = createNextActions();
  const nextSource = () => {
    const press = pressNextSource(state.listed, gaps);
    state.listed = press.listed;
    if (press.open) opened.push('source');
  };
  const setFor = (selecting: boolean) =>
    setNextAction('items', nextSourceAction(status, selecting, nextSource));
  setNextAction('items', nextSourceAction(status, false, nextSource));
  const press = () => nextAction('items')?.onPress();
  return { state, opened, nextAction, setFor, setNextAction, press };
};

describe("Next: Source is the page footer's action on the Items tab", () => {
  it('is the Items tab footer action, under its test id', () => {
    const page = itemsPage([]);
    expect(page.nextAction('items')).toMatchObject({
      label: 'Next: Source',
      testId: 'tender-items-next-source',
    });
  });

  it('is not in the footer of another tab', () => {
    const page = itemsPage([]);
    const others: TabKey[] = ['summary', 'plan', 'source', 'evaluate', 'log'];
    for (const tab of others) expect(page.nextAction(tab)).toBeUndefined();
  });

  it('gives way to the bulk-action bar while lines are selected', () => {
    const page = itemsPage([]);
    page.setFor(true);
    expect(page.nextAction('items')).toBeUndefined();
    page.setFor(false);
    expect(page.nextAction('items')).toBeDefined();
  });

  it('is kept on an equal set and gone once the tab clears it', () => {
    const page = itemsPage([]);
    const first = page.nextAction('items');
    page.setFor(false);
    expect(page.nextAction('items')).toBe(first);
    page.setNextAction('items', undefined);
    expect(page.nextAction('items')).toBeUndefined();
  });

  it('is not shown once the tender is confirmed', () => {
    expect(itemsPage([], 'CONFIRMED').nextAction('items')).toBeUndefined();
  });

  it('holds one action per step, so each stage tab can set its own', () => {
    const page = itemsPage([]);
    const source = { label: 'Next: Evaluate', testId: 'x', onPress: () => {} };
    page.setNextAction('source', source);
    expect(page.nextAction('source')).toBe(source);
    expect(page.nextAction('items')?.testId).toBe('tender-items-next-source');
  });
});

describe('OMS-REG-PRCM-ITM-01.14 the first Next: Source with gaps stays and lists them', () => {
  it('lists the gaps on the first press of the footer action and opens nothing', () => {
    const page = itemsPage([{ kind: 'incomplete', count: 1 }]);
    page.press();
    expect(page.state.listed).toBe(true);
    expect(page.opened).toEqual([]);
  });
});

describe('OMS-REG-PRCM-ITM-01.15 a second Next: Source opens the Source tab', () => {
  it('opens the Source tab on the second press of the footer action', () => {
    const page = itemsPage([{ kind: 'incomplete', count: 1 }]);
    page.press();
    page.press();
    expect(page.opened).toEqual(['source']);
  });

  it('opens the Source tab on the first press when nothing holds up confirming', () => {
    const page = itemsPage([]);
    page.press();
    expect(page.opened).toEqual(['source']);
  });
});
