import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid loads.
import '../../utils/fakeDom';
import { FakeElement } from '../../utils/fakeDom';
import { TextArea } from './TextArea';

/*
 * TextArea's description: a caller's own `aria-describedby` (the tender Plan
 * tab's Notes points at its card's "Your team only" badge) joins the field's
 * helper or error message rather than replacing it, so a save error is still
 * announced.
 */
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const render = (build: () => unknown): FakeElement =>
  createRoot(d => {
    dispose = d;
    return build();
  }) as FakeElement;

const find = (
  root: FakeElement,
  test: (el: FakeElement) => boolean
): FakeElement | undefined => {
  for (const child of root.childNodes)
    if (child instanceof FakeElement) {
      if (test(child)) return child;
      const found = find(child, test);
      if (found) return found;
    }
  return undefined;
};
const textareaIn = (root: FakeElement) =>
  find(root, el => el.tagName === 'textarea')!;
const describedBy = (root: FakeElement) =>
  textareaIn(root).getAttribute('aria-describedby');

describe('TextArea aria-describedby', () => {
  it('points at the caller’s id when the field has no message', () => {
    const root = render(() => (
      <TextArea id="notes" label="Notes" aria-describedby="team-only" />
    ));
    expect(describedBy(root)).toBe('team-only');
  });

  it('keeps the error message, then the caller’s id', () => {
    const root = render(() => (
      <TextArea
        id="notes"
        label="Notes"
        error="Notes can't be changed once finalised"
        aria-describedby="team-only"
      />
    ));
    expect(describedBy(root)).toBe('notes-message team-only');
    const message = find(root, el => el.getAttribute('id') === 'notes-message');
    expect(message?.textContent).toBe("Notes can't be changed once finalised");
  });

  it('keeps the helper text, then the caller’s id', () => {
    const root = render(() => (
      <TextArea
        id="notes"
        label="Notes"
        helperText="Shown on the report"
        aria-describedby="team-only"
      />
    ));
    expect(describedBy(root)).toBe('notes-message team-only');
  });

  it('has its own message alone, or nothing, without a caller’s id', () => {
    expect(
      describedBy(render(() => <TextArea id="a" label="A" error="Wrong" />))
    ).toBe('a-message');
    dispose?.();
    expect(describedBy(render(() => <TextArea id="b" label="B" />))).toBeNull();
  });
});
