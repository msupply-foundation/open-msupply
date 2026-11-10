import { describe, expect, it } from 'vitest';
import { createNextActions, type NextAction } from './TenderPageContext';
import type { TabKey } from './tenderSteps';

/*
 * The tender page's footer holds the open tab's Next action
 * (`TenderPageFooter` renders `nextAction(open tab)`). Each stage tab sets its
 * own for its step; the Items tab's Next: Source is tested with the tab's own
 * code in procurement-items/itemsNextSource.test.ts.
 */

const action = (label: string): NextAction => ({
  label,
  testId: `next-${label}`,
  onPress: () => {},
});

describe('the tender page footer holds the open tab’s Next action', () => {
  it('holds one action per step, so each stage tab can set its own', () => {
    const { setNextAction, nextAction } = createNextActions();
    const items = action('items');
    const source = action('source');
    setNextAction('items', items);
    setNextAction('source', source);
    expect(nextAction('items')).toBe(items);
    expect(nextAction('source')).toBe(source);
    for (const tab of ['plan', 'evaluate'] satisfies TabKey[])
      expect(nextAction(tab)).toBeUndefined();
  });

  it('shows none on the Summary and Log tabs', () => {
    const { nextAction } = createNextActions();
    expect(nextAction('summary')).toBeUndefined();
    expect(nextAction('log')).toBeUndefined();
  });

  it('keeps the action on an equal set and drops it once cleared', () => {
    const { setNextAction, nextAction } = createNextActions();
    const onPress = () => {};
    const first = { label: 'Next', testId: 'next', onPress };
    setNextAction('items', first);
    setNextAction('items', { label: 'Next', testId: 'next', onPress });
    expect(nextAction('items')).toBe(first);
    setNextAction('items', undefined);
    expect(nextAction('items')).toBeUndefined();
  });
});
