import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
// No DOM here: fakeDom is imported first, so it's installed before Solid.
import '../../utils/fakeDom';
import type { FakeElement } from '../../utils/fakeDom';
import { Spinner, type SpinnerProps } from './Spinner';

/*
 * Spinner — a spinning ring that tells a screen reader something is loading,
 * unless it's `decorative`, beside a control that already says it's busy.
 * Sized in rem by default, or in em to follow the text around it.
 */
let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

// The component returns its <Show>'s accessor: read it for the element.
const mount = (props: SpinnerProps = {}): FakeElement =>
  createRoot(d => {
    dispose = d;
    const rendered = Spinner(props) as unknown;
    return typeof rendered === 'function' ? rendered() : rendered;
  }) as FakeElement;

describe('Spinner', () => {
  it('is a labelled status at 2rem by default', () => {
    const ring = mount({ label: 'Loading lines' });
    expect(ring.getAttribute('role')).toBe('status');
    expect(ring.getAttribute('aria-label')).toBe('Loading lines');
    expect(ring.getAttribute('aria-hidden')).toBeNull();
    expect(ring.style.props.get('font-size')).toBe('2rem');
  });

  it('takes its size in rem from sizeRem', () => {
    expect(mount({ sizeRem: 1.25 }).style.props.get('font-size')).toBe(
      '1.25rem'
    );
  });

  it('takes its size in em from sizeEm, so it follows the text around it', () => {
    const ring = mount({ sizeEm: 0.85 });
    expect(ring.style.props.get('font-size')).toBe('0.85em');
  });

  it('prefers sizeEm when both sizes are given', () => {
    const ring = mount({ sizeEm: 0.85, sizeRem: 3 });
    expect(ring.style.props.get('font-size')).toBe('0.85em');
  });

  it('is hidden from screen readers, with no role or label, when decorative', () => {
    const ring = mount({ decorative: true, label: 'Loading lines' });
    expect(ring.getAttribute('aria-hidden')).toBe('true');
    expect(ring.getAttribute('role')).toBeNull();
    expect(ring.getAttribute('aria-label')).toBeNull();
  });
});
