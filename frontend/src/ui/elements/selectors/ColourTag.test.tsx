import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Renders into ui/utils/fakeDom, imported first.
import '../../utils/fakeDom';
import { fire, press, type FakeElement } from '../../utils/fakeDom';

import { ColourTagPicker, TAG_COLOURS } from './ColourTag';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

const blue = TAG_COLOURS[0].value;
const green = TAG_COLOURS[1].value;

const open = (
  colour: string | null,
  extra: { allowCustom?: boolean; onReset?: () => void } = {}
) => {
  const onSelect = vi.fn();
  const root = createRoot(d => {
    dispose = d;
    return <ColourTagPicker colour={colour} onSelect={onSelect} {...extra} />;
  }) as unknown as FakeElement;
  const panel = root.all().find(el => el.getAttribute('popover') === 'auto')!;
  fire(panel, 'beforetoggle', { newState: 'open' });
  const swatch = (name: string) =>
    root
      .all()
      .find(el => el.getAttribute('data-testid') === `colour-swatch-${name}`)!;
  return { onSelect, swatch };
};

describe('ColourTagPicker', () => {
  it('picks a colour when none is set', () => {
    const { onSelect, swatch } = open(null);
    press(swatch('blue'));
    expect(onSelect).toHaveBeenCalledWith(blue);
  });

  it('changes to another colour', () => {
    const { onSelect, swatch } = open(blue);
    press(swatch('green'));
    expect(onSelect).toHaveBeenCalledWith(green);
  });

  it('removes the colour through No colour', () => {
    const { onSelect, swatch } = open(blue.toUpperCase());
    expect(swatch('blue').getAttribute('aria-pressed')).toBe('true');
    expect(swatch('none').getAttribute('aria-pressed')).toBe('false');
    press(swatch('none'));
    expect(onSelect).toHaveBeenCalledWith('');
  });

  it('shows No colour selected when there is no colour', () => {
    const { swatch } = open(null);
    expect(swatch('none').getAttribute('aria-pressed')).toBe('true');
  });

  it('offers no No colour swatch in custom mode, where Reset clears', () => {
    const { swatch } = open(blue, { allowCustom: true, onReset: vi.fn() });
    expect(swatch('none')).toBeUndefined();
  });
});
