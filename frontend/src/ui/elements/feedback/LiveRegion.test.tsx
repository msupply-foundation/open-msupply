import { createRoot, createSignal, Show } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid.
import '../../utils/fakeDom';
import type { FakeElement } from '../../utils/fakeDom';
import { LiveRegion } from './LiveRegion';

/*
 * LiveRegion — status text a screen reader reads out politely. It has to be
 * on the page before its content arrives, or the content is often not read.
 */
let dispose: (() => void) | undefined;

afterEach(() => dispose?.());

describe('LiveRegion', () => {
  it('is a polite, atomic status region', () => {
    const el = createRoot(d => {
      dispose = d;
      return <LiveRegion testId="counts">2 items to add.</LiveRegion>;
    }) as unknown as FakeElement;
    expect(el.getAttribute('role')).toBe('status');
    expect(el.getAttribute('aria-live')).toBe('polite');
    expect(el.getAttribute('aria-atomic')).toBe('true');
    expect(el.getAttribute('data-testid')).toBe('counts');
    expect(el.textContent).toBe('2 items to add.');
  });

  it('stays the same element while its content comes and goes', () => {
    const [text, setText] = createSignal<string>();
    const el = createRoot(d => {
      dispose = d;
      return (
        <LiveRegion>
          <Show when={text()}>{value => <p>{value()}</p>}</Show>
        </LiveRegion>
      );
    }) as unknown as FakeElement;
    expect(el.textContent).toBe('');
    setText('1 item to add.');
    expect(el.textContent).toBe('1 item to add.');
    expect(el.getAttribute('role')).toBe('status');
    setText(undefined);
    expect(el.textContent).toBe('');
  });
});
