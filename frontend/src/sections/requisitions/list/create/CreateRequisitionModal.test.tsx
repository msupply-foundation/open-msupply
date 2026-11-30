import { children, createRoot, createSignal, type JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NameOption, NameSearchProps } from '@/domain/name';

// OMS-FUN-DIS-03.24, General path of a store with no customer programs. The
// picker is a stub that records its props; no DOM needed.

const { shown, passThrough, createGeneral } = vi.hoisted(() => ({
  shown: {} as { customerPicker?: NameSearchProps },
  passThrough: (p: { children?: JSX.Element }) => p.children,
  createGeneral: vi.fn(),
}));

vi.mock('@/ui/elements/feedback/Dialog', () => ({
  Dialog: (p: { actions?: JSX.Element; children: JSX.Element }) =>
    children(() => [p.actions, p.children]),
}));
vi.mock('@/domain/name', () => ({
  NameSearch: (p: NameSearchProps) => {
    shown.customerPicker = p;
    return null;
  },
}));
vi.mock('@/ui/elements/tabs/Tabs', () => ({
  Tabs: passThrough,
  TabList: () => null,
  TabPanel: passThrough,
}));
vi.mock('@/ui/layout/Stack/Stack', () => ({ Stack: passThrough }));
vi.mock('@/ui/layout/Stack/HStack', () => ({ HStack: passThrough }));
vi.mock('@/ui/elements/inputs/FieldRow', () => ({ FieldRow: passThrough }));
vi.mock('@/ui/elements/buttons/Button', () => ({ Button: () => null }));
vi.mock('@/ui/elements/buttons/StandardButtons', () => ({
  CancelButton: () => null,
}));
vi.mock('@/ui/elements/selectors/Combobox', () => ({ Combobox: () => null }));
vi.mock('@/ui/elements/feedback/Alert', () => ({ Alert: () => null }));
vi.mock('@/ui/elements/feedback/StatusMarker', () => ({
  StatusMarker: () => null,
}));
vi.mock('@/ui/icons', () => ({ AlertTriangleIcon: () => null }));
vi.mock('@/ui/utils/createFocusTarget', () => ({
  createFocusTarget: () => ({ focus: () => {} }),
}));
vi.mock('@/intl', () => ({ t: (key: string) => key }));
vi.mock('@/api/graphql', () => ({ graphqlFetch: vi.fn() }));
vi.mock('./createRequisition', () => ({
  createGeneralRequisition: createGeneral,
  createProgramRequisition: vi.fn(),
}));

import { CreateRequisitionModal } from './CreateRequisitionModal';

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

const customer: NameOption = {
  id: 'customer-1',
  code: 'C1',
  name: 'Claude Clinic',
  isSupplier: false,
  isDonor: false,
  isOnHold: false,
  isStore: false,
};

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  shown.customerPicker = undefined;
  createGeneral.mockReset();
});

describe('OMS-FUN-DIS-03.24 — each opening starts empty', () => {
  it('clears the customer after a failed create and Cancel, and the same customer creates again', async () => {
    createGeneral.mockResolvedValue({ kind: 'error', message: 'rejected' });
    const [open, setOpen] = createSignal(true);
    createRoot(d => {
      dispose = d;
      return (
        <CreateRequisitionModal
          storeId="store-1"
          open={open()}
          programCapable={false}
          onClose={() => setOpen(false)}
          onCreated={() => {}}
        />
      );
    });

    const firstPicker = shown.customerPicker;
    firstPicker!.onSelect(customer);
    await settle();
    expect(createGeneral).toHaveBeenCalledTimes(1);

    setOpen(false);
    setOpen(true);
    expect(shown.customerPicker).not.toBe(firstPicker);
    expect(shown.customerPicker?.selected).toBeUndefined();

    // Same customer again (#2777).
    shown.customerPicker!.onSelect(customer);
    await settle();
    expect(createGeneral).toHaveBeenCalledTimes(2);
  });
});

describe('OMS-FUN-DIS-03.9 — a rejected General create can be retried', () => {
  it('shows the customer while creating, clears it on rejection, and the same customer retries', async () => {
    let reject!: (r: { kind: 'error'; message: string }) => void;
    createGeneral.mockImplementationOnce(
      () => new Promise(resolve => (reject = resolve))
    );
    createRoot(d => {
      dispose = d;
      return (
        <CreateRequisitionModal
          storeId="store-1"
          open
          programCapable={false}
          onClose={() => {}}
          onCreated={() => {}}
        />
      );
    });

    shown.customerPicker!.onSelect(customer);
    await settle();
    expect(shown.customerPicker?.selected?.id).toBe('customer-1');

    reject({ kind: 'error', message: 'rejected' });
    await settle();
    // An empty value resets the picker, so any next pick counts.
    expect(shown.customerPicker?.selected).toBeUndefined();

    createGeneral.mockResolvedValue({ kind: 'error', message: 'rejected' });
    shown.customerPicker!.onSelect(customer);
    await settle();
    expect(createGeneral).toHaveBeenCalledTimes(2);
  });
});
