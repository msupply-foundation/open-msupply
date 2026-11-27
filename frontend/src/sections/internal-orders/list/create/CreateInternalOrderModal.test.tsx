import { children, createRoot, createSignal, type JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NameOption, NameSearchProps } from '../../../../domain/name';

type SelectProps = {
  value?: string;
  onChange: (option: { id: string } | null) => void;
};

// OMS-REG-REPL-04.111. Pickers, selects and the Create button are stubs that
// record their props; no DOM needed.

const { shown, passThrough } = vi.hoisted(() => ({
  shown: { selects: {} } as {
    supplierPicker?: NameSearchProps;
    create?: { disabled?: boolean };
    selects: Record<string, SelectProps>;
  },
  passThrough: (p: { children?: JSX.Element }) => p.children,
}));

vi.mock('../../../../ui/elements/feedback/Dialog', () => ({
  Dialog: (p: { actions: JSX.Element; children: JSX.Element }) =>
    children(() => [p.actions, p.children]),
}));
vi.mock('../../../../domain/name', () => ({
  NameSearch: (p: NameSearchProps) => {
    shown.supplierPicker = p;
    return null;
  },
}));
vi.mock('../../../../ui/elements/buttons/Button', () => ({
  Button: (p: { disabled?: boolean }) => {
    shown.create = p;
    return null;
  },
}));
vi.mock('../../../../ui/layout/Stack/Stack', () => ({ Stack: passThrough }));
vi.mock('../../../../ui/layout/Stack/HStack', () => ({ HStack: passThrough }));
vi.mock('../../../../ui/elements/inputs/FieldRow', () => ({
  FieldRow: passThrough,
}));
vi.mock('../../../../ui/elements/buttons/StandardButtons', () => ({
  CancelButton: () => null,
}));
vi.mock('../../../../ui/elements/selectors/Combobox', () => ({
  Combobox: (p: SelectProps & { inputTestId: string }) => {
    shown.selects[p.inputTestId] = p;
    return null;
  },
}));
vi.mock('../../../../ui/elements/feedback/Spinner', () => ({
  Spinner: () => null,
}));
vi.mock('../../../../ui/elements/feedback/Alert', () => ({
  Alert: () => null,
}));
vi.mock('../../../../ui/elements/feedback/StatusMarker', () => ({
  StatusMarker: () => null,
}));
vi.mock('../../../../ui/icons', () => ({ AlertTriangleIcon: () => null }));
vi.mock('../../../../ui/utils/createFocusTarget', () => ({
  createFocusTarget: () => ({}),
}));
vi.mock('../../../../intl', () => ({ t: (key: string) => key }));
// One program supplied by supplier-1, and one master list.
vi.mock('../../../../api/graphql', () => ({
  graphqlFetch: async () => ({
    kind: 'success',
    data: {
      supplierProgramRequisitionSettings: [
        {
          programId: 'program-1',
          programName: 'Malaria',
          tagName: 'Tag',
          suppliers: [{ id: 'supplier-1', name: 'Claude Store' }],
          orderTypes: [
            {
              id: 'type-1',
              name: 'Normal',
              isEmergency: false,
              availablePeriods: [{ id: 'period-1', name: 'Jan' }],
            },
          ],
        },
      ],
      masterLists: { nodes: [{ id: 'list-1', name: 'Essentials' }] },
    },
  }),
}));
vi.mock('./createInternalOrder', () => ({
  createGeneralOrder: vi.fn(),
  createProgramOrder: vi.fn(),
}));

import { CreateInternalOrderModal } from './CreateInternalOrderModal';

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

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
  shown.supplierPicker = undefined;
  shown.create = undefined;
  shown.selects = {};
});

const select = (id: string) => shown.selects[`create-internal-order-${id}`]!;

const renderModal = () => {
  const [open, setOpen] = createSignal(true);
  createRoot(d => {
    dispose = d;
    return (
      <CreateInternalOrderModal
        storeId="store-1"
        open={open()}
        onClose={() => setOpen(false)}
        onCreated={() => {}}
      />
    );
  });
  return { setOpen };
};

describe('OMS-REG-REPL-04.111 — each opening starts empty', () => {
  it('shows the picked supplier and enables Create', async () => {
    renderModal();
    await settle();
    expect(shown.supplierPicker?.selected).toBeUndefined();
    expect(shown.create?.disabled).toBe(true);

    shown.supplierPicker!.onSelect(supplier);
    expect(shown.supplierPicker?.selected?.id).toBe('supplier-1');
    expect(shown.create?.disabled).toBe(false);
  });

  it('clears the supplier field after a cancelled opening (issue 2777)', async () => {
    const { setOpen } = renderModal();
    await settle();
    shown.supplierPicker!.onSelect(supplier);

    setOpen(false);
    setOpen(true);
    await settle();

    expect(shown.supplierPicker?.selected).toBeUndefined();
    expect(shown.create?.disabled).toBe(true);

    // Same supplier again.
    shown.supplierPicker!.onSelect(supplier);
    expect(shown.supplierPicker?.selected?.id).toBe('supplier-1');
    expect(shown.create?.disabled).toBe(false);
  });

  it('clears program, order type, period and master list on reopen', async () => {
    const { setOpen } = renderModal();
    await settle();
    shown.supplierPicker!.onSelect(supplier);
    select('master-list').onChange({ id: 'list-1' });
    expect(select('master-list').value).toBe('list-1');

    setOpen(false);
    setOpen(true);
    await settle();
    expect(select('master-list').value).toBeUndefined();

    shown.supplierPicker!.onSelect(supplier);
    select('program').onChange({ id: 'program-1' });
    select('order-type').onChange({ id: 'type-1' });
    select('period').onChange({ id: 'period-1' });
    expect(select('period').value).toBe('period-1');
    expect(shown.create?.disabled).toBe(false);

    setOpen(false);
    setOpen(true);
    await settle();
    expect(shown.supplierPicker?.selected).toBeUndefined();
    expect(select('program').value).toBeUndefined();
    expect(select('order-type').value).toBeUndefined();
    expect(select('period').value).toBeUndefined();
    expect(select('master-list').value).toBeUndefined();
    expect(shown.create?.disabled).toBe(true);
  });
});
