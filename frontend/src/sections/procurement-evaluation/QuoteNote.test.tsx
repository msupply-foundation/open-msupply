import { createRoot, type JSX } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LineQuote } from './linePage';

/*
 * The Note cell (spec/procurement/evaluation/ui-surface.md § evaluator
 * comment): the box saves the comment when the user leaves it, a common
 * comment goes on the end and saves, and read only it opens nothing. No e2e
 * suite reaches the Evaluate line. The Popover, TextArea and Button are
 * stand-ins that record their props, so this runs without a DOM: `template`
 * hands out a stand-in node and `insert` only resolves what it's given, which
 * still renders the controls inside the cell.
 */

vi.mock('solid-js/web', async importOriginal => {
  const web = await importOriginal<typeof import('solid-js/web')>();
  const node = (): unknown =>
    new Proxy(() => undefined, {
      // `Show` asks a child's `length` to tell a render function from a node.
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

// Reads a JSX child the stand-ins returned, so conditional content renders.
const resolve = (value: unknown): unknown =>
  typeof value === 'function' && !Reflect.get(value, Symbol.for('fake-node'))
    ? resolve((value as () => unknown)())
    : Array.isArray(value)
      ? value.map(resolve)
      : value;

interface PopoverProps {
  triggerLabel: string;
  triggerTestId: string;
  openOnHover?: boolean;
  children: JSX.Element;
}
interface TextAreaProps {
  ref: (field: HTMLTextAreaElement) => void;
  value: string;
  onBlur: (event: { currentTarget: { value: string } }) => void;
}
interface ButtonProps {
  'data-testid'?: string;
  onClick: () => void;
  children: JSX.Element;
}

let shown: {
  popovers: PopoverProps[];
  fields: TextAreaProps[];
  commonButtons: { label: string; onClick: () => void }[];
};

vi.mock('@/ui/elements/feedback/Popover', () => ({
  Popover: (p: PopoverProps) => {
    shown.popovers.push(p);
    return resolve(p.children);
  },
}));
vi.mock('@/ui/elements/inputs/TextArea', () => ({
  TextArea: (p: TextAreaProps) => {
    shown.fields.push(p);
    return 'field';
  },
}));
vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (p: ButtonProps) => {
    if (p['data-testid'] === 'quote-common-comment')
      shown.commonButtons.push({
        label: String(resolve(p.children)),
        onClick: p.onClick,
      });
    return 'button';
  },
}));
vi.mock('@/intl', () => ({
  t: (key: string) => key,
  tPlural: (key: string, count: number) => `${key} ${count}`,
  formatNumber: (n: number) => String(n),
}));

import { QuoteNote } from './QuoteJudging';

beforeEach(() => {
  shown = { popovers: [], fields: [], commonButtons: [] };
});

const quote = (evaluatorComment: string | null) =>
  ({ id: 'q1', evaluatorComment }) as LineQuote;

const render = (
  comment: string | null,
  editable: boolean,
  onSave: (text: string) => void = () => undefined
) =>
  createRoot(dispose => {
    QuoteNote({ quote: quote(comment), editable, onSave });
    return dispose;
  });

describe('OMS-REG-PRCM-EVL-04.21 the comment saves when the user leaves it', () => {
  it('opens a box with the comment, and saves what is in it on blur', () => {
    const onSave = vi.fn();
    render('Meets specification', true, onSave);
    expect(shown.popovers[0]?.triggerTestId).toBe('quote-evaluator-comment');
    expect(shown.fields).toHaveLength(1);
    expect(shown.fields[0]!.value).toBe('Meets specification');

    shown.fields[0]!.onBlur({ currentTarget: { value: 'Late delivery' } });
    expect(onSave).toHaveBeenCalledWith('Late delivery');
  });
});

describe('OMS-REG-PRCM-EVL-04.22 a common comment goes on the end of the comment', () => {
  it('adds it after "; " to what is in the box, shows it there and saves', () => {
    const onSave = vi.fn();
    render('Meets specification', true, onSave);
    const field = { value: 'Meets specification' } as HTMLTextAreaElement;
    shown.fields[0]!.ref(field);
    const common = shown.commonButtons.find(
      button => button.label === 'tender.evaluation.common-lead-time-long'
    );

    common!.onClick();
    const expected =
      'Meets specification; tender.evaluation.common-lead-time-long';
    expect(field.value).toBe(expected);
    expect(onSave).toHaveBeenCalledWith(expected);
  });

  it('is the whole comment when there is none yet', () => {
    const onSave = vi.fn();
    render(null, true, onSave);
    shown.fields[0]!.ref({ value: '' } as HTMLTextAreaElement);
    shown.commonButtons[0]!.onClick();
    expect(onSave).toHaveBeenCalledWith(
      'tender.evaluation.common-meets-specification'
    );
  });
});

describe('OMS-REG-PRCM-EVL-04.31 read only, the Note shows the comment and opens no box', () => {
  it('shows the comment on hover, with no field and no common comments', () => {
    render('Meets specification', false);
    expect(shown.popovers).toHaveLength(1);
    expect(shown.popovers[0]!.openOnHover).toBe(true);
    expect(shown.popovers[0]!.triggerLabel).toBe('Meets specification');
    expect(shown.fields).toHaveLength(0);
    expect(shown.commonButtons).toHaveLength(0);
  });

  it('shows nothing when there is no comment', () => {
    render(null, false);
    expect(shown.popovers).toHaveLength(0);
  });
});
