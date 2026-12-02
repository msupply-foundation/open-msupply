import { createRoot, createSignal } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The tenders list's bulk actions. Delete asks first and cancelling deletes
 * nothing (OMS-REG-PRCM-OVW-04.14); it is disabled with its reason while any
 * selected tender can't be deleted (-04.13); a clean duplicate clears the
 * selection (-03.18). The library components are stand-ins that keep their
 * props.
 */

interface ButtonProps {
  'data-testid'?: string;
  disabled?: boolean;
  'aria-describedby'?: string;
  onClick: () => void;
}
interface ConfirmProps {
  title: string;
  message: string;
  confirmLabel?: string;
  confirmVariant?: string;
  onClose: () => void;
  onConfirm: () => void;
}

const shown: { buttons: Record<string, ButtonProps>; confirm?: ConfirmProps } =
  { buttons: {} };

vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (p: ButtonProps) => {
    shown.buttons[p['data-testid'] ?? ''] = p;
    return 'button';
  },
}));
vi.mock('@/ui/elements/feedback/ConfirmDialog', () => ({
  ConfirmDialog: (p: ConfirmProps) => {
    shown.confirm = p;
    return 'confirm';
  },
}));
vi.mock('@/ui/elements/feedback/Dialog', () => ({ Dialog: () => 'dialog' }));
vi.mock('@/ui/elements/feedback/Alert', () => ({ Alert: () => 'alert' }));
vi.mock('@/ui/elements/buttons/StandardButtons', () => ({
  DialogCloseButton: () => 'close',
}));
vi.mock('@/ui/layout/Stack/Stack', () => ({
  Stack: (p: { children: unknown }) => p.children,
}));
vi.mock('@/ui/elements/typography/Text', () => ({ Text: () => 'text' }));
vi.mock('@/ui/icons', () => ({ CopyIcon: () => '', TrashIcon: () => '' }));
vi.mock('@/intl', () => ({
  t: (key: string) => key,
  tPlural: (key: string, count: number) => `${key}:${count}`,
}));
const graphqlFetch = vi.fn();
vi.mock('@/api/graphql', () => ({
  graphqlFetch: (...args: unknown[]) => graphqlFetch(...args),
  isForbidden: () => false,
  missingPermissions: () => [],
  reportPermissionDenied: () => undefined,
}));

import { TenderBulkActions } from './TenderBulkActions';
import type { TenderSelection } from '../tenderOverview';

const mount = (selection: TenderSelection[]) => {
  const refetchList = vi.fn();
  const clearSelection = vi.fn();
  const dispose = createRoot(dispose => {
    const [current] = createSignal(selection);
    TenderBulkActions({
      storeId: 's1',
      selection: current,
      refetchList,
      clearSelection,
    });
    return dispose;
  });
  return { refetchList, clearSelection, dispose };
};

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  shown.buttons = {};
  shown.confirm = undefined;
  graphqlFetch.mockReset();
});

describe('OMS-REG-PRCM-OVW-04.13 — delete availability on the list', () => {
  it('is disabled while any selected tender is not deletable', () => {
    const { dispose } = mount([
      { id: 'a', number: 1, deletable: true },
      { id: 'b', number: 2, deletable: false },
    ]);
    // The button is the first-rendered node; the reason is described by it.
    const button = shown.buttons['delete-tenders-button'];
    expect(button.disabled).toBe(true);
    expect(button['aria-describedby']).toBe('tender-delete-disabled-reason');
    dispose();
  });

  it('is open when every selected tender is deletable', () => {
    const { dispose } = mount([{ id: 'a', number: 1, deletable: true }]);
    const button = shown.buttons['delete-tenders-button'];
    expect(button.disabled).toBe(false);
    expect(button['aria-describedby']).toBeUndefined();
    dispose();
  });
});

describe('OMS-REG-PRCM-OVW-04.14 — confirm before deleting', () => {
  it('asks first, with a destructive Delete, and cancelling deletes nothing', async () => {
    const { dispose, clearSelection } = mount([
      { id: 'a', number: 1, deletable: true },
      { id: 'b', number: 2, deletable: true },
    ]);
    shown.buttons['delete-tenders-button'].onClick();
    await tick();
    expect(shown.confirm?.title).toBe('tender.overview.delete-confirm-title');
    expect(shown.confirm?.message).toBe('tender.overview.delete-confirm:2');
    expect(shown.confirm?.confirmLabel).toBe('button.delete');
    expect(shown.confirm?.confirmVariant).toBe('danger');
    expect(graphqlFetch).not.toHaveBeenCalled();
    shown.confirm?.onClose();
    await tick();
    expect(graphqlFetch).not.toHaveBeenCalled();
    expect(clearSelection).not.toHaveBeenCalled();
    dispose();
  });

  it('confirming deletes the selected tenders and clears the selection', async () => {
    graphqlFetch.mockResolvedValue({
      kind: 'success',
      data: {
        deleteTenders: [
          { id: 'a', response: { __typename: 'DeleteResponse' } },
          { id: 'b', response: { __typename: 'DeleteResponse' } },
        ],
      },
    });
    const { dispose, clearSelection, refetchList } = mount([
      { id: 'a', number: 1, deletable: true },
      { id: 'b', number: 2, deletable: true },
    ]);
    shown.buttons['delete-tenders-button'].onClick();
    await tick();
    shown.confirm?.onConfirm();
    await tick();
    expect(graphqlFetch).toHaveBeenCalledTimes(1);
    expect(graphqlFetch.mock.calls[0][1]).toEqual({
      storeId: 's1',
      ids: ['a', 'b'],
    });
    expect(refetchList).toHaveBeenCalled();
    expect(clearSelection).toHaveBeenCalled();
    dispose();
  });
});

describe('OMS-REG-PRCM-OVW-03.18 — duplicate', () => {
  it('copies every selected tender in one action, then clears the selection', async () => {
    graphqlFetch.mockResolvedValue({
      kind: 'success',
      data: {
        duplicateTenders: [
          { id: 'a', response: { __typename: 'TenderNode' } },
          { id: 'b', response: { __typename: 'TenderNode' } },
        ],
      },
    });
    const { dispose, clearSelection, refetchList } = mount([
      { id: 'a', number: 1, deletable: false },
      { id: 'b', number: 2, deletable: true },
    ]);
    shown.buttons['duplicate-tenders-button'].onClick();
    await tick();
    expect(graphqlFetch.mock.calls[0][1]).toEqual({
      storeId: 's1',
      ids: ['a', 'b'],
    });
    expect(refetchList).toHaveBeenCalled();
    expect(clearSelection).toHaveBeenCalled();
    dispose();
  });

  it('keeps the selection when a tender was refused, until the report is dismissed', async () => {
    graphqlFetch.mockResolvedValue({
      kind: 'success',
      data: {
        duplicateTenders: [
          { id: 'a', response: { __typename: 'TenderNode' } },
          {
            id: 'b',
            response: {
              __typename: 'DuplicateTenderError',
              error: { description: 'refused' },
            },
          },
        ],
      },
    });
    const { dispose, clearSelection } = mount([
      { id: 'a', number: 1, deletable: true },
      { id: 'b', number: 2, deletable: true },
    ]);
    shown.buttons['duplicate-tenders-button'].onClick();
    await tick();
    expect(clearSelection).not.toHaveBeenCalled();
    dispose();
  });
});
