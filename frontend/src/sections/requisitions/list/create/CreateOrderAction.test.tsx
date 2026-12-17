import { children, createRoot, type JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NameOption, NameSearchProps } from '@/domain/name';

// OMS-FUN-DIS-03.23. Dialogs, picker and buttons are stubs that record their
// props; no DOM needed.

const { shown, passThrough } = vi.hoisted(() => ({
  shown: {
    dialogs: {} as Record<string, { open: boolean }>,
    buttons: {} as Record<string, { onClick: () => void }>,
  } as {
    dialogs: Record<string, { open: boolean }>;
    buttons: Record<string, { onClick: () => void }>;
    supplierPicker?: NameSearchProps;
    cancel?: { onClick: () => void };
  },
  passThrough: (p: { children?: JSX.Element }) => p.children,
}));

vi.mock('@/ui/elements/feedback/Dialog', () => ({
  Dialog: (p: {
    testId: string;
    open: boolean;
    actions?: JSX.Element;
    children: JSX.Element;
  }) => {
    shown.dialogs[p.testId] = p;
    return children(() => [p.actions, p.children]);
  },
}));
vi.mock('@/domain/name', () => ({
  NameSearch: (p: NameSearchProps) => {
    shown.supplierPicker = p;
    return null;
  },
}));
vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (p: { 'data-testid': string; onClick: () => void }) => {
    shown.buttons[p['data-testid']] = p;
    return null;
  },
}));
vi.mock('@/ui/elements/buttons/StandardButtons', () => ({
  CancelButton: (p: { onClick: () => void }) => {
    shown.cancel = p;
    return null;
  },
}));
vi.mock('@/ui/layout/Stack/Stack', () => ({ Stack: passThrough }));
vi.mock('@/ui/elements/inputs/FieldRow', () => ({ FieldRow: passThrough }));
vi.mock('@/ui/elements/feedback/Alert', () => ({ Alert: () => null }));
vi.mock('@/ui/elements/table/DataTable', () => ({ DataTable: () => null }));
vi.mock('@/ui/elements/table/tableHelpers', () => ({
  CommentHeader: () => null,
  getCellDefinition: () => ({}),
  getNumberCell: () => ({}),
}));
vi.mock('@/ui/icons', () => ({ PlusCircleIcon: () => null }));
vi.mock('@/intl', () => ({ t: (key: string) => key }));
vi.mock('@/api/graphql', () => ({
  graphqlFetch: async () => ({
    kind: 'success',
    data: { requisitions: { nodes: [] } },
  }),
}));

import { CreateOrderAction } from './CreateOrderAction';

const supplier: NameOption = {
  id: 'supplier-1',
  code: 'S1',
  name: 'Claude Store',
  isSupplier: true,
  isDonor: false,
  isOnHold: false,
  isStore: true,
};

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  shown.dialogs = {};
  shown.buttons = {};
  shown.supplierPicker = undefined;
  shown.cancel = undefined;
});

describe('OMS-FUN-DIS-03.23 — each opening starts at an empty supplier search', () => {
  it('clears the supplier after a cancelled opening, and the same supplier moves on again', () => {
    createRoot(d => {
      dispose = d;
      return <CreateOrderAction storeId="store-1" onCreated={() => {}} />;
    });
    const openFlow = () => shown.buttons['create-order-button']!.onClick();
    const pickStep = () => shown.dialogs['create-order-modal']!.open;

    openFlow();
    shown.supplierPicker!.onSelect(supplier);
    expect(shown.supplierPicker?.selected?.id).toBe('supplier-1');
    expect(pickStep()).toBe(true);

    shown.cancel!.onClick();
    openFlow();
    expect(shown.supplierPicker?.selected).toBeUndefined();
    expect(pickStep()).toBe(false);

    // Same supplier again (#2777).
    shown.supplierPicker!.onSelect(supplier);
    expect(shown.supplierPicker?.selected?.id).toBe('supplier-1');
    expect(pickStep()).toBe(true);
  });
});
