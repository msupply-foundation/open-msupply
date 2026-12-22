import { children, createRoot, createSignal } from 'solid-js';
import type { JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScreenErrorBoundary } from './ScreenErrorBoundary';

/*
 * The boundary that stops a screen's drawing error from leaving a white page
 * (#3543; spec/startup/rules.md § a screen that fails to draw). Components here
 * render no DOM (vitest.workspace.ts), so each screen returns a string and the
 * test reads what the boundary resolves to: the screen's, or the stand-in's.
 */

const mount = (
  screen: () => JSX.Element,
  address?: () => string
): { shown: () => unknown; retry: () => void; dispose: () => void } => {
  let retry: () => void = () => {
    throw new Error('the stand-in was never drawn');
  };
  let shown!: () => unknown;
  const dispose = createRoot(disposeRoot => {
    const resolved = children(() => (
      <ScreenErrorBoundary
        address={address}
        fallback={r => {
          retry = r;
          return 'stand-in';
        }}
      >
        {screen()}
      </ScreenErrorBoundary>
    ));
    shown = resolved;
    return disposeRoot;
  });
  return { shown, retry: () => retry(), dispose };
};

/** A screen that throws while it's drawn whenever `broken` is true. */
const Screen = (props: { broken: () => boolean; name?: string }) => (
  <>
    {(() => {
      if (props.broken()) throw new Error('drawing failed');
      return props.name ?? 'screen';
    })()}
  </>
);

describe('ScreenErrorBoundary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the stand-in, not nothing, when a screen throws while drawn (OMS-REG-LGN-05.16)', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const view = mount(() => <Screen broken={() => true} />);
    expect(view.shown()).toBe('stand-in');
    // The error still reaches the console, where support reads it.
    expect(consoleError).toHaveBeenCalledWith(
      'A screen failed to draw:',
      expect.objectContaining({ message: 'drawing failed' })
    );
    view.dispose();
  });

  it('catches a screen that breaks after it was first drawn (OMS-REG-LGN-05.16)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const [broken, setBroken] = createSignal(false);
    const view = mount(() => <Screen broken={broken} />);
    expect(view.shown()).toBe('screen');
    setBroken(true);
    expect(view.shown()).toBe('stand-in');
    view.dispose();
  });

  it('draws the screen again on Try again, and falls back again if it still throws (OMS-REG-LGN-05.17)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const [broken, setBroken] = createSignal(true);
    const view = mount(() => <Screen broken={broken} />);
    expect(view.shown()).toBe('stand-in');

    view.retry();
    expect(view.shown()).toBe('stand-in');

    setBroken(false);
    view.retry();
    expect(view.shown()).toBe('screen');
    view.dispose();
  });

  it('draws afresh once the address changes, with no Try again (OMS-REG-LGN-05.18)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const [address, setAddress] = createSignal('/store-a/inventory/stock');
    // The screen is whatever the address names; only the first one is broken.
    const view = mount(
      () => (
        <Screen
          broken={() => address() === '/store-a/inventory/stock'}
          name={address()}
        />
      ),
      address
    );
    expect(view.shown()).toBe('stand-in');
    setAddress('/store-b');
    expect(view.shown()).toBe('/store-b');
    view.dispose();
  });

  it('stays on the stand-in while the address is unchanged', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const [address, setAddress] = createSignal('/store-a');
    const [broken, setBroken] = createSignal(true);
    const view = mount(() => <Screen broken={broken} />, address);
    expect(view.shown()).toBe('stand-in');
    // Fixed underneath, but nothing asked to draw it again yet.
    setBroken(false);
    expect(view.shown()).toBe('stand-in');
    setAddress('/store-a');
    expect(view.shown()).toBe('stand-in');
    view.dispose();
  });
});
