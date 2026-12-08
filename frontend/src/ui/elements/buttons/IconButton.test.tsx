import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * An icon button disabled with a reason says why without a mouse — the
 * `<Button>` contract (Button.test.tsx; kdd/disabled-reason). Rendered into
 * ui/utils/fakeDom, imported first: the suite has no DOM.
 */
import '../../utils/fakeDom';
import { fakeDocument, fire, type FakeElement } from '../../utils/fakeDom';

import { IconButton } from './IconButton';

const REASON = 'Only a line on a new shipment can be deleted.';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const mount = (disabledReason?: string) => {
  const onClick = vi.fn();
  const button = createRoot(d => {
    dispose = d;
    return (
      <IconButton
        icon=""
        label="Delete line"
        data-testid="delete-line-button"
        disabled
        disabledReason={disabledReason}
        onClick={onClick}
      />
    );
  }) as unknown as FakeElement;
  const bubble = () =>
    fakeDocument.body.all().find(el => el.getAttribute('role') === 'tooltip');
  return { button, bubble, onClick };
};

describe('an icon button disabled with a reason', () => {
  it('stays focusable and keeps its label as its name', () => {
    const { button } = mount(REASON);
    expect(button.disabled).toBeFalsy();
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Delete line');
  });

  it('shows its reason when pressed, in place of its label tooltip', () => {
    const { button, bubble, onClick } = mount(REASON);
    expect(button.getAttribute('title')).toBeNull();
    fire(button, 'click');
    expect(bubble()?.popoverOpen).toBe(true);
    expect(bubble()?.textContent).toBe(REASON);
    expect(button.getAttribute('aria-describedby')).toBe(
      bubble()?.getAttribute('id')
    );
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is natively disabled with no reason, as before', () => {
    const { button, bubble } = mount();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('title')).toBe('Delete line');
    expect(bubble()).toBeUndefined();
  });
});
