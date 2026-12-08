import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LinesOutcome } from '@/domain/selection';

/*
 * The tender's Delete window (spec/procurement/items ui-surface I1 § delete
 * window): the shared per-line outcome dialog, worded for tenders. The library
 * components are stand-ins that record their props, so the phases can be
 * driven without a DOM.
 */

interface ButtonProps {
  onClick: () => unknown;
  'data-testid'?: string;
}

const shown: {
  dialog?: { title: unknown; description: unknown; actions: unknown };
  stack?: { children: unknown };
  buttons: Record<string, ButtonProps>;
  alerts: { severity: string; children: unknown }[];
} = { buttons: {}, alerts: [] };

// Reads a JSX child the stand-ins returned, so conditional content renders.
const resolve = (value: unknown): unknown =>
  typeof value === 'function'
    ? resolve((value as () => unknown)())
    : Array.isArray(value)
      ? value.map(resolve)
      : value;

const record = (p: ButtonProps) => {
  if (p['data-testid']) shown.buttons[p['data-testid']] = p;
  return 'button';
};

vi.mock('@/ui/elements/feedback/Dialog', () => ({
  Dialog: (p: NonNullable<typeof shown.dialog>) => {
    shown.dialog = p;
    return 'dialog';
  },
}));
vi.mock('@/ui/elements/feedback/Alert', () => ({
  Alert: (p: { severity: string; children: unknown }) => {
    shown.alerts.push(p);
    return 'alert';
  },
}));
// The partial outcome's count is a <p>, which needs a DOM: the stack is read
// only where it holds none.
vi.mock('@/ui/layout/Stack/Stack', () => ({
  Stack: (p: { children: unknown }) => {
    shown.stack = p;
    return 'stack';
  },
}));
vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (p: ButtonProps) => record(p),
}));
vi.mock('@/ui/elements/buttons/StandardButtons', () => ({
  CancelButton: (p: ButtonProps) => record(p),
}));
vi.mock('@/ui/icons', () => ({ TrashIcon: () => '' }));
vi.mock('@/intl', async importOriginal => ({
  ...(await importOriginal<typeof import('@/intl')>()),
  t: (key: string) => key,
  tPlural: (key: string, count: number) => `${key}:${count}`,
}));

import { DeleteLinesWindow } from './DeleteLinesWindow';
import type { TenderLine } from './itemsList';

const LINES = [{ id: 'l2' }, { id: 'l4' }] as TenderLine[];

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  delete shown.dialog;
  delete shown.stack;
  shown.buttons = {};
  shown.alerts = [];
});

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const open = (outcome: LinesOutcome) => {
  const onDelete = vi.fn((_ids: string[]) => Promise.resolve(outcome));
  const onClose = vi.fn();
  createRoot(d => {
    dispose = d;
    return (
      <DeleteLinesWindow lines={LINES} onDelete={onDelete} onClose={onClose} />
    );
  });
  resolve(shown.dialog!.actions);
  return { onDelete, onClose };
};

const pressDelete = async () => {
  shown.buttons['confirmation-modal-ok']!.onClick();
  await flush();
  resolve(shown.dialog!.actions);
};

describe('OMS-REG-PRCM-ITM-05.3 the Delete window says how many lines it deletes', () => {
  it('asks "Are you sure?" with the count, not the lines', () => {
    open({ applied: 2 });
    expect(shown.dialog!.title).toBe('heading.are-you-sure');
    expect(resolve(shown.dialog!.description)).toBe(
      'messages.confirm-delete-tender-lines:2'
    );
  });
});

describe('OMS-REG-PRCM-ITM-05.8 cancelling the Delete window deletes nothing', () => {
  it('closes without deleting', () => {
    const { onDelete, onClose } = open({ applied: 2 });
    shown.buttons['dialog-button-cancel']!.onClick();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('OMS-REG-PRCM-ITM-05.4 deleting several selected lines removes them all', () => {
  it('deletes the lines it opened on, and closes once every one went', async () => {
    const { onDelete, onClose } = open({ applied: 2 });
    await pressDelete();
    expect(onDelete).toHaveBeenCalledWith(['l2', 'l4']);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('OMS-REG-PRCM-ITM-05.6 deleting once the tender is confirmed is rejected', () => {
  it('stays open on a refusal of every line, showing the reason once', async () => {
    const { onClose } = open({
      applied: 0,
      message: 'Lines can be changed only while the tender is in Planning',
    });
    await pressDelete();
    expect(onClose).not.toHaveBeenCalled();
    expect(shown.dialog!.title).toBe('heading.cannot-do-that');
    resolve(shown.dialog!.description);
    resolve(shown.stack!.children);
    expect(shown.alerts).toHaveLength(1);
    expect(shown.alerts[0]!.children).toBe(
      'Lines can be changed only while the tender is in Planning'
    );
    // Only Close is left, and it closes.
    expect(shown.buttons['dialog-button-ok']).toBeDefined();
    shown.buttons['dialog-button-ok']!.onClick();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('says some could not be deleted when only some went', async () => {
    const { onClose } = open({ applied: 1, message: 'Not in Planning' });
    await pressDelete();
    expect(onClose).not.toHaveBeenCalled();
    expect(shown.dialog!.title).toBe('heading.some-not-deleted');
  });
});

describe('a Delete whose request does not go through', () => {
  it('closes, leaving the error modal to say why', async () => {
    const { onClose } = open({ applied: 0 });
    await pressDelete();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
