import { createRoot } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LineQuote } from './linePage';

/*
 * The decision buttons on an Evaluate line (spec/procurement/evaluation/
 * ui-surface.md § decision, preferred and rank): the cross, tick and star are
 * drawn as boxed buttons of one size, the size that squares with a small
 * field, in the row and the quote details panel. IconButton and Button are
 * stand-ins that record their props, so this runs without a DOM (as
 * QuoteNote.test.tsx). What they measure and their colours on screen are
 * checked in the browser, in e2e/specs/procurement-evaluation-regression.
 */

vi.mock('solid-js/web', async importOriginal => {
  const web = await importOriginal<typeof import('solid-js/web')>();
  const node = (): unknown =>
    new Proxy(() => undefined, {
      get: (_, key) =>
        key === Symbol.for('fake-node')
          ? true
          : key === 'length'
            ? 0
            : key === Symbol.toPrimitive
              ? undefined
              : node(),
      set: () => true,
      apply: () => node(),
    });
  return {
    ...web,
    template: () => node,
    delegateEvents: () => undefined,
    insert: (_: unknown, value: unknown) => {
      web.effect(() => resolve(value));
    },
  };
});

const resolve = (value: unknown): unknown =>
  typeof value === 'function' && !Reflect.get(value, Symbol.for('fake-node'))
    ? resolve((value as () => unknown)())
    : Array.isArray(value)
      ? value.map(resolve)
      : value;

interface ButtonProps {
  'data-testid'?: string;
  class?: string;
  bordered?: boolean;
  size?: string;
  variant?: string;
}

let iconButtons: ButtonProps[];
let buttons: ButtonProps[];

vi.mock('@/ui/elements/buttons/IconButton', () => ({
  IconButton: (p: ButtonProps) => {
    iconButtons.push(p);
    return 'icon-button';
  },
}));
vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (p: ButtonProps) => {
    buttons.push(p);
    return 'button';
  },
}));
vi.mock('@/intl', () => ({
  t: (key: string) => key,
  tPlural: (key: string, count: number) => `${key} ${count}`,
  formatNumber: (n: number) => String(n),
}));

import { PreferredStar, QuoteDecision } from './QuoteJudging';

beforeEach(() => {
  iconButtons = [];
  buttons = [];
});

const quote = (isPreferred: boolean) =>
  ({
    id: 'q1',
    evaluationOutcome: isPreferred ? 'ACCEPTABLE' : 'NOT_EVALUATED',
    isPreferred,
  }) as LineQuote;

const renderRow = (isPreferred = false) =>
  createRoot(dispose => {
    QuoteDecision({
      quote: quote(isPreferred),
      mode: 'edit',
      sourcingType: 'COMPETITIVE',
      narrow: false,
      reason: undefined,
      onPress: () => undefined,
      onSelect: () => undefined,
    });
    PreferredStar({
      quote: quote(isPreferred),
      editable: true,
      onPress: () => undefined,
    });
    return dispose;
  });

describe('OMS-REG-PRCM-EVL-04.38 the cross, tick and star are boxed alike at one size, in the row and the panel', () => {
  it('draws the cross, the tick and the star as boxed buttons of one size', () => {
    renderRow();
    const testIds = iconButtons.map(b => b['data-testid']);
    expect(testIds).toEqual([
      'quote-decision-disqualified',
      'quote-decision-acceptable',
      'quote-decision-preferred',
    ]);
    for (const button of iconButtons) {
      expect(button.bordered).toBe(true);
      // The size that squares with the page's small fields, on touch too.
      expect(button.size).toBe('small-field');
    }
  });

  it('boxes the panel’s labelled star as an outlined button', () => {
    createRoot(dispose => {
      PreferredStar({
        quote: quote(false),
        editable: true,
        labelled: true,
        onPress: () => undefined,
      });
      return dispose;
    });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.variant).toBe('secondary');
  });
});
