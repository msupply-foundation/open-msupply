import { createRoot, createSignal, Show, type JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The selection actions whose save is all-or-nothing — Delete lines and Change
 * location — after the server refuses a line (OMS-REG-INV-03.103). The dialogs
 * live in the detail view's selection footer, which unmounts when the selection
 * clears, and the view clears it on any commit. So a refusal must not commit:
 * the dialog stays to report it and the rows are stamped. Mounted here inside
 * a Show on the selection, with an onCommit that clears it as the view's does.
 * The library components are stand-ins that record their props.
 */

interface ButtonProps {
  onClick: () => unknown;
  'data-testid'?: string;
}

const shown: {
  dialog?: { actions: unknown; description: unknown };
  buttons: Record<string, ButtonProps>;
  alerts: { severity: string }[];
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

vi.mock('@/ui/elements/feedback/Dialog', async () => {
  const { onCleanup } = await import('solid-js');
  return {
    Dialog: (p: { actions: unknown; description: unknown }) => {
      shown.dialog = p;
      // Unmounted (the selection footer went away): nothing on screen.
      onCleanup(() => {
        if (shown.dialog === p) delete shown.dialog;
      });
      return 'dialog';
    },
  };
});
vi.mock('@/ui/elements/feedback/Alert', () => ({
  // Children hold <p>s, which need a DOM; the severity says which phase.
  Alert: (p: { severity: string }) => {
    shown.alerts.push(p);
    return 'alert';
  },
}));
vi.mock('@/ui/elements/buttons/Button', () => ({
  Button: (p: ButtonProps) => record(p),
}));
vi.mock('@/ui/elements/buttons/StandardButtons', () => ({
  CancelButton: (p: ButtonProps) => record(p),
}));
vi.mock('@/ui/elements/inputs/FieldRow', () => ({ FieldRow: () => '' }));
vi.mock('@/domain/location', () => ({ LocationVolumeSelect: () => '' }));
vi.mock('@/ui/icons', () => ({ MapPinIcon: () => '', TrashIcon: () => '' }));
vi.mock('@/intl', () => ({
  t: (key: string) => key,
  tPlural: (key: string) => key,
}));

const runBatch = vi.fn();
vi.mock('../lines/stocktakeLineUpdate', () => ({
  runBatchStocktakeLines: (...args: unknown[]) => runBatch(...args),
}));

import { ChangeLocationAction } from './ChangeLocationAction';
import { DeleteLinesAction } from './DeleteLinesAction';

type ActionProps = {
  selectedIds: () => string[];
  onCommit: () => void;
  onError: () => void;
};

const actions: {
  name: string;
  open: string;
  apply: string;
  render: (p: ActionProps) => JSX.Element;
}[] = [
  {
    name: 'Delete lines',
    open: 'delete-lines-button',
    apply: 'confirmation-modal-ok',
    render: p => (
      <DeleteLinesAction
        storeId="store"
        disabled={false}
        onShowErrors={() => undefined}
        {...p}
      />
    ),
  },
  {
    name: 'Change location',
    open: 'change-location-button',
    apply: 'dialog-button-ok',
    render: p => (
      <ChangeLocationAction
        storeId="store"
        disabled={false}
        locations={[]}
        onShowErrors={() => undefined}
        {...p}
      />
    ),
  },
];

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  delete shown.dialog;
  shown.buttons = {};
  shown.alerts = [];
  runBatch.mockReset();
});

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

// Selects two lines, opens the action and applies it.
const apply = async (action: (typeof actions)[number]) => {
  const onCommit = vi.fn();
  const onError = vi.fn();
  createRoot(d => {
    dispose = d;
    const [selected, setSelected] = createSignal(['a', 'b']);
    return (
      <Show when={selected().length > 0}>
        {action.render({
          selectedIds: selected,
          onCommit: () => {
            onCommit();
            setSelected([]);
          },
          onError,
        })}
      </Show>
    );
  });
  shown.buttons[action.open]!.onClick();
  resolve(shown.dialog!.actions);
  shown.buttons[action.apply]!.onClick();
  await flush();
  return { onCommit, onError };
};

const commit = { inserted: [], updated: [], deletedIds: [] };

describe.each(actions)('$name on an all-or-nothing save', action => {
  it('keeps the dialog open on a refusal, saying so, and marks the lines (OMS-REG-INV-03.103)', async () => {
    const errors = new Map([['a', 'StockLineReducedBelowZero']]);
    runBatch.mockResolvedValue({ commit, errors });

    const { onCommit, onError } = await apply(action);

    expect(onCommit).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(errors);
    expect(shown.dialog).toBeDefined();
    resolve(shown.dialog!.description);
    expect(shown.alerts.map(a => a.severity)).toEqual(['error']);
  });

  it('applies a clean save and closes', async () => {
    runBatch.mockResolvedValue({ commit, errors: new Map() });

    const { onCommit, onError } = await apply(action);

    expect(onCommit).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(shown.dialog).toBeUndefined();
  });
});
