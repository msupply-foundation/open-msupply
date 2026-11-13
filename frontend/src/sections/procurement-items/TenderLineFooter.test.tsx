/* eslint-disable solid/reactivity -- the Button stand-in reads its props
 * directly: it records what it was given, which is the assertion here. */
import { createRoot, type JSX } from 'solid-js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';

/*
 * The line window's footer: which buttons it shows for a new line and for an
 * existing one, in order, with their labels and test ids. The standard
 * buttons are the real ones; only the Button they all render is a stand-in
 * that records its label, test id, variant and confirm role, so this runs
 * without a DOM.
 */

interface Shown {
  testId: string;
  label: string;
  variant?: string;
  confirms?: string;
  noConfirm?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onClick?: () => void;
}

// A child as the DOM would resolve it: accessors read, arrays flattened.
const flat = (value: unknown): unknown[] =>
  typeof value === 'function'
    ? flat((value as () => unknown)())
    : Array.isArray(value)
      ? value.flatMap(flat)
      : value === undefined || value === null
        ? []
        : [value];

vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (props: {
    'data-testid'?: string;
    variant?: string;
    confirms?: string;
    'data-no-confirm'?: string;
    disabled?: boolean;
    loading?: boolean;
    onClick?: () => void;
    children?: JSX.Element;
  }): unknown => ({
    testId: props['data-testid'] ?? '',
    label: flat(props.children).join(''),
    variant: props.variant,
    confirms: props.confirms,
    noConfirm: props['data-no-confirm'] !== undefined,
    disabled: props.disabled,
    loading: props.loading,
    onClick: props.onClick,
  }),
}));

import {
  TenderLineFooter,
  type TenderLineFooterProps,
} from './TenderLineFooter';

beforeAll(() => {
  setDictionaries({ en: commonEn });
  setLocale('en');
});

const footer = (overrides: Partial<TenderLineFooterProps> = {}): Shown[] =>
  createRoot(dispose => {
    const shown = flat(
      TenderLineFooter({
        isNew: false,
        running: undefined,
        canAdd: true,
        canStep: () => true,
        step: () => undefined,
        ok: () => undefined,
        cancel: () => undefined,
        ...overrides,
      })
    ) as Shown[];
    dispose();
    return shown;
  });

const labels = (shown: Shown[]) =>
  shown.map(button => [button.label, button.testId]);

describe('OMS-REG-PRCM-ITM-03.14 Save & next saves the line and opens the next as shown', () => {
  it('shows Cancel, Save & previous, Save & next and Save for an existing line', () => {
    expect(labels(footer())).toEqual([
      ['Cancel', 'dialog-button-cancel'],
      ['Save & previous', 'tender-line-previous'],
      ['Save & next', 'dialog-button-next-and-ok'],
      ['Save', 'dialog-button-ok'],
    ]);
  });

  it('shows Cancel and Add line for a new line, with no stepping', () => {
    expect(labels(footer({ isNew: true }))).toEqual([
      ['Cancel', 'dialog-button-cancel'],
      ['Add line', 'dialog-button-ok'],
    ]);
  });

  it('never labels a save OK', () => {
    const all = [...footer(), ...footer({ isNew: true })];
    expect(all.map(button => button.label)).not.toContain('OK');
    expect(all.some(button => button.label.startsWith('OK'))).toBe(false);
  });

  it('disables each step at the end of the list it would move past', () => {
    const shown = footer({ canStep: direction => direction === 'previous' });
    const byId = (id: string) => shown.find(button => button.testId === id);
    expect(byId('tender-line-previous')?.disabled).toBe(false);
    expect(byId('dialog-button-next-and-ok')?.disabled).toBe(true);
  });

  it('steps the window in the direction of the button chosen', () => {
    const step = vi.fn();
    const shown = footer({ step });
    shown.find(button => button.testId === 'tender-line-previous')?.onClick?.();
    shown
      .find(button => button.testId === 'dialog-button-next-and-ok')
      ?.onClick?.();
    expect(step.mock.calls).toEqual([['previous'], ['next']]);
  });

  it('shows the spinner on the pressed button only, and disables every save', () => {
    const cases = [
      ['previous', 'tender-line-previous'],
      ['next', 'dialog-button-next-and-ok'],
      ['ok', 'dialog-button-ok'],
    ] as const;
    for (const [running, pressed] of cases) {
      // While a save runs the window reports no step as possible.
      const shown = footer({ running, canStep: () => false }).filter(
        button => button.testId !== 'dialog-button-cancel'
      );
      expect(
        shown.filter(button => button.loading).map(button => button.testId)
      ).toEqual([pressed]);
      expect(shown.every(button => button.disabled || button.loading)).toBe(
        true
      );
    }
  });

  it('shows the spinner on Add line while a new line is saving', () => {
    const shown = footer({ isNew: true, running: 'ok' });
    const add = shown.find(button => button.testId === 'dialog-button-ok');
    expect(add?.loading).toBe(true);
  });

  it('lets Enter run Save & next and never Save & previous', () => {
    const shown = footer();
    const byId = (id: string) => shown.find(button => button.testId === id);
    // Enter runs the button that claims the "continuing" role.
    expect(byId('dialog-button-next-and-ok')?.confirms).toBe('continuing');
    expect(byId('tender-line-previous')?.confirms).toBeUndefined();
    expect(
      shown
        .filter(button => button.confirms === 'continuing')
        .map(b => b.testId)
    ).toEqual(['dialog-button-next-and-ok']);
  });

  // Every footer button declares its part in Enter: a confirm role, or, for
  // Save & previous, that it has none on purpose, so the dialog doesn't take
  // it for a confirm left without one (browser matrix: "1 of 4 footer
  // buttons declare no confirm role").
  it('has every footer button declare a confirm role or none on purpose', () => {
    const undeclared = footer()
      .filter(button => !button.confirms && !button.noConfirm)
      .map(button => button.testId);
    expect(undeclared).toEqual([]);
    expect(
      footer().find(button => button.testId === 'tender-line-previous')
        ?.noConfirm
    ).toBe(true);
  });
});
