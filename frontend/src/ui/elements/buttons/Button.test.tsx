import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * A disabled button says why without a mouse (ui-standards/controls § blocked
 * affordances; #2854; kdd/disabled-reason). A `title` was never read on a
 * touch screen, nor by a keyboard (a disabled button can't take focus), nor
 * even with a mouse in Chromium, which hides a disabled button's title. So a
 * button disabled with a reason stays focusable and pressable, the press,
 * focus or hover shows the reason, and nothing it would do happens.
 *
 * The suite runs without a DOM (vitest.workspace.ts): the button renders into
 * ui/utils/fakeDom, imported first, and its reason bubble portals into that
 * document's body.
 */
import '../../utils/fakeDom';
import { fakeDocument, fire, type FakeElement } from '../../utils/fakeDom';

import { Button, type ButtonProps } from './Button';

const REASON = 'Dispense or clear the list first, then edit.';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
});

const mount = (
  props: Partial<ButtonProps> & { disabled?: boolean } = {},
  startDisabled = props.disabled ?? true
) => {
  const onClick = vi.fn();
  const [disabled, setDisabled] = createSignal(startDisabled);
  const root = createRoot(d => {
    dispose = d;
    return (
      <Button
        data-testid="edit-dispense-button"
        onClick={onClick}
        {...props}
        disabled={disabled()}
      >
        Edit
      </Button>
    );
  }) as unknown as FakeElement;
  const button = root;
  const bubble = () =>
    fakeDocument.body.all().find(el => el.getAttribute('role') === 'tooltip');
  return { button, bubble, onClick, setDisabled };
};

describe('a button disabled with a reason', () => {
  it('stays focusable: aria-disabled, not natively disabled', () => {
    const { button } = mount({ disabledReason: REASON });
    expect(button.disabled).toBeFalsy();
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('is described by its reason, for a screen reader', () => {
    const { button, bubble } = mount({ disabledReason: REASON });
    expect(bubble()?.textContent).toBe(REASON);
    expect(button.getAttribute('aria-describedby')).toBe(
      bubble()?.getAttribute('id')
    );
  });

  it('keeps a description it was given, after its reason', () => {
    const { button, bubble } = mount({
      disabledReason: REASON,
      'aria-describedby': 'hint',
    });
    expect(button.getAttribute('aria-describedby')).toBe(
      `${bubble()?.getAttribute('id')} hint`
    );
  });

  it('shows its reason when pressed or tapped, and does nothing else', () => {
    const { button, bubble, onClick } = mount({ disabledReason: REASON });
    expect(bubble()?.popoverOpen).toBe(false);
    const click = fire(button, 'click');
    expect(bubble()?.popoverOpen).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
    // Not a form submit either: a disabled Save inside a form stays put.
    expect(click.defaultPrevented).toBe(true);
  });

  it('shows its reason on keyboard focus, and hides it on blur', () => {
    vi.useFakeTimers();
    const { button, bubble } = mount({ disabledReason: REASON });
    button.focus();
    expect(bubble()?.popoverOpen).toBe(true);
    button.blur();
    vi.runAllTimers();
    expect(bubble()?.popoverOpen).toBe(false);
  });

  it('shows its reason on hover, in place of any title', () => {
    vi.useFakeTimers();
    const { button, bubble } = mount({
      disabledReason: REASON,
      title: 'Edit this visit',
    });
    expect(button.getAttribute('title')).toBeNull();
    fire(button, 'mouseenter');
    expect(bubble()?.popoverOpen).toBe(true);
    fire(button, 'mouseleave');
    vi.runAllTimers();
    expect(bubble()?.popoverOpen).toBe(false);
  });

  it('names the bubble after the button, for the e2e suites', () => {
    const { bubble } = mount({ disabledReason: REASON });
    expect(bubble()?.getAttribute('data-testid')).toBe(
      'edit-dispense-button-disabled-reason'
    );
  });

  it('acts again, and drops the reason, once it is enabled', () => {
    const { button, bubble, onClick, setDisabled } = mount({
      disabledReason: REASON,
      title: 'Edit this visit',
    });
    setDisabled(false);
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(button.getAttribute('aria-describedby')).toBeNull();
    expect(button.getAttribute('title')).toBe('Edit this visit');
    expect(bubble()).toBeUndefined();
    fire(button, 'click');
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe('a button whose reason does not apply', () => {
  it('ignores the reason while enabled', () => {
    const { button, bubble, onClick } = mount(
      { disabledReason: REASON },
      false
    );
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(bubble()).toBeUndefined();
    fire(button, 'click');
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('is natively disabled while busy, reason or not', () => {
    const { button, bubble } = mount({ disabledReason: REASON, loading: true });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(bubble()).toBeUndefined();
  });

  it('is natively disabled with no reason, as before', () => {
    const { button, bubble } = mount();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-disabled')).toBeNull();
    expect(bubble()).toBeUndefined();
  });
});
