import { describe, expect, it } from 'vitest';
import { guardClickAway } from './clickAway';

/*
 * A click away from the Note's box only closes it (spec/procurement/
 * evaluation ui-surface EV2 › evaluator comment, OMS-REG-PRCM-EVL-04.36,
 * .37): the click that follows a press outside the box is stopped before the
 * bid's row hears it, while a press on another bid's Note goes through. The
 * page is a plain EventTarget here, its targets tagged by name.
 */

type Spot = 'box' | 'row' | 'note' | 'elsewhere';
const at = (spot: Spot) => ({ spot }) as unknown as EventTarget;
const spotOf = (target: EventTarget | null) =>
  (target as unknown as { spot: Spot } | null)?.spot;

/**
 * A press then its click, at one spot; whether the click went through. A
 * plain EventTarget has no tree to stop the click travelling down, so a
 * stopped click shows as a cancelled one (the guard does both).
 */
const pressAndClick = (page: EventTarget, spot: Spot) => {
  const target = at(spot);
  const event = (type: string) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'target', { value: target });
    return e;
  };
  page.dispatchEvent(event('pointerdown'));
  return page.dispatchEvent(event('click'));
};

const guard = (page: EventTarget) =>
  guardClickAway(
    page,
    target => spotOf(target) === 'box',
    target => spotOf(target) === 'note'
  );

describe('OMS-REG-PRCM-EVL-04.36 a click away from the comment box only closes it', () => {
  it('stops the click on a bid’s row that follows a press outside the box', () => {
    const page = new EventTarget();
    const closed = guard(page);
    // The box closes on the press, before the click.
    page.addEventListener('pointerdown', () => closed(), { once: true });
    expect(pressAndClick(page, 'row')).toBe(false);
  });

  it('lets clicks inside the box through', () => {
    const page = new EventTarget();
    guard(page);
    expect(pressAndClick(page, 'box')).toBe(true);
  });

  it('stops only that one click: once the box has closed, the next click goes through', () => {
    const page = new EventTarget();
    const closed = guard(page);
    page.addEventListener('pointerdown', () => closed(), { once: true });
    expect(pressAndClick(page, 'row')).toBe(false);
    expect(pressAndClick(page, 'row')).toBe(true);
  });

  it('stops nothing once the box closed some other way (Done, X, Escape)', () => {
    const page = new EventTarget();
    const closed = guard(page);
    closed();
    expect(pressAndClick(page, 'row')).toBe(true);
  });
});

describe('OMS-REG-PRCM-EVL-04.37 another bid’s Note opens its box while one is open', () => {
  it('lets the press on another Note through, so it opens that box', () => {
    const page = new EventTarget();
    const closed = guard(page);
    page.addEventListener('pointerdown', () => closed(), { once: true });
    expect(pressAndClick(page, 'note')).toBe(true);
  });
});
