import { readFileSync } from 'node:fs';
import { createRoot } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LineQuote } from './linePage';

const css = readFileSync(
  new URL('./EvaluateLine.module.css', import.meta.url),
  'utf8'
);

/*
 * The decision buttons on an Evaluate line (spec/procurement/evaluation/
 * ui-surface.md § decision, preferred and rank, evaluator comment): the cross,
 * tick and star are boxed alike at one size, in the row and the quote details
 * panel, and a lit star and a Note with a comment are in the action blue, as
 * orange marks problems on the line. IconButton and Button are stand-ins that
 * record their props, so this runs without a DOM (as QuoteNote.test.tsx).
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

/** The declarations of the CSS rule whose selector is exactly `selector`. */
const rule = (selector: string): string => {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('OMS-REG-PRCM-EVL-04.30 the cross, tick and star are boxed alike, in the row and the panel', () => {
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
      expect(button.size).toBe(iconButtons[0]!.size);
      expect(button.class).toContain('decisionButton');
    }
  });

  it('sizes them at the small input height, as the Note', () => {
    expect(rule('.decisionButton[data-size]')).toContain(
      'block-size: var(--input-height-sm)'
    );
    expect(rule('.noteTrigger')).toContain(
      'block-size: var(--input-height-sm)'
    );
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

describe('OMS-REG-PRCM-EVL-04.29 a lit star and a Note with a comment are blue, not orange', () => {
  it('colours a lit star with the action blue, outline and star', () => {
    const lit = rule('.star[data-lit][aria-pressed]');
    expect(lit).toContain('border-color: var(--secondary-main)');
    expect(lit).toContain('color: var(--secondary-main)');
    expect(lit).not.toContain('--primary-main');
  });

  it('colours a Note with a comment with the action blue', () => {
    const filled = rule('.noteFilled');
    expect(filled).toContain('border-color: var(--secondary-main)');
    expect(filled).toContain('color: var(--secondary-main)');
    expect(filled).not.toContain('--primary-main');
  });
});
