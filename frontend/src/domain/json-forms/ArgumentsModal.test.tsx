import { children, createRoot, type JSX } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreOption } from '../store/storeResource';
import type { NameOption } from '../name/nameResource';
import type { ItemOption } from '../item/itemResource';

/*
 * A form reopened from a link restores its pickers' labels with by-id lookups
 * (OMS-REG-RPT-10.50 for the store list). A pick made before a lookup answers
 * must win over its late reply: the picker shows what will be submitted. The
 * modal's own effect runs for real; the pickers, the lookups and the dialog
 * are stand-ins.
 */

type StorePickerProps = {
  selected: StoreOption[];
  onChange: (stores: StoreOption[]) => void;
};
type NamePickerProps = {
  selected?: NameOption;
  onSelect: (name: NameOption | null) => void;
};
type ItemPickerProps = {
  selectedItem?: ItemOption;
  onSelect: (item: ItemOption | null) => void;
};
const shown: {
  stores?: StorePickerProps;
  name?: NamePickerProps;
  item?: ItemPickerProps;
  ok?: () => void;
} = {};

// Each lookup answers when the test says so.
const deferred = <T,>() => {
  let answer: (value: T) => void = () => {};
  const promise = new Promise<T>(resolve => {
    answer = resolve;
  });
  return { promise, answer: (value: T) => answer(value) };
};
let storeLookup = deferred<StoreOption[]>();
let nameLookup = deferred<NameOption | null>();
let itemLookup = deferred<ItemOption | null>();

vi.mock('../../ui/elements/feedback/Dialog', () => ({
  Dialog: (p: { actions: JSX.Element; children: JSX.Element }) =>
    children(() => [p.actions, p.children]),
}));
vi.mock('../../ui/elements/buttons/Button', () => ({
  Button: (p: { 'data-testid'?: string; onClick: () => void }) => {
    if (p['data-testid'] === 'report-arguments-ok') shown.ok = p.onClick;
    return null;
  },
}));
vi.mock('../store/StoreMultiSearch', () => ({
  StoreMultiSearch: (p: StorePickerProps) => {
    shown.stores = p;
    return null;
  },
}));
vi.mock('../name/NameSearch', () => ({
  NameSearch: (p: NamePickerProps) => {
    shown.name = p;
    return null;
  },
}));
vi.mock('../item/ItemSearch', () => ({
  ItemSearch: (p: ItemPickerProps) => {
    shown.item = p;
    return null;
  },
}));
vi.mock('../store/storeResource', () => ({
  fetchStoresByIds: () => storeLookup.promise,
}));
vi.mock('../name/nameResource', () => ({
  fetchNameById: () => nameLookup.promise,
}));
vi.mock('../item/itemResource', () => ({
  fetchItemById: () => itemLookup.promise,
}));
vi.mock('../../store/storeContext', () => ({
  storeContext: () => ({ storePreferences: {} }),
  currentStoreId: () => 'store-session',
}));
vi.mock('../location/locationResource', () => ({
  fetchLocations: async () => [],
}));
vi.mock('../program/programResource', () => ({
  fetchPeriods: async () => [],
  fetchPrograms: async () => [],
}));

import '@/ui/utils/fakeDom';
const { ArgumentsModal } = await import('./ArgumentsModal');

const store = (id: string) => ({ id, code: id }) as unknown as StoreOption;
const name = (id: string) => ({ id, name: id }) as unknown as NameOption;
const item = (id: string, itemName: string) =>
  ({ id, name: itemName }) as unknown as ItemOption;

const report = {
  argumentSchema: {
    jsonSchema: {
      properties: {
        storeIds: { type: 'string' },
        customerId: { type: 'string' },
        itemId: { type: 'string' },
      },
    },
    uiSchema: {
      elements: [
        { type: 'MultiStoreSearch', scope: '#/properties/storeIds' },
        {
          type: 'NameSearch',
          scope: '#/properties/customerId',
          options: { nameType: 'customer' },
        },
        { type: 'ItemSearch', scope: '#/properties/itemId' },
      ],
    },
  },
};

let dispose = () => {};
let submitted: Record<string, unknown>[] = [];

beforeEach(() => {
  storeLookup = deferred();
  nameLookup = deferred();
  itemLookup = deferred();
  shown.stores = shown.name = shown.item = shown.ok = undefined;
  submitted = [];
  createRoot(d => {
    dispose = d;
    return ArgumentsModal({
      report,
      open: true,
      initialValues: {
        storeIds: JSON.stringify(['saved-store']),
        customerId: 'saved-name',
        itemId: 'saved-item',
        itemName: 'Saved item',
      },
      onClose: () => {},
      onSubmit: args => submitted.push(args),
    });
  });
});
afterEach(() => dispose());

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const submit = () => {
  shown.ok?.();
  return submitted[0];
};

describe('a form reopened from a link', () => {
  it('shows the saved picks once the lookups answer', async () => {
    storeLookup.answer([store('saved-store')]);
    nameLookup.answer(name('saved-name'));
    itemLookup.answer(item('saved-item', 'Saved item'));
    await settle();
    expect(shown.stores?.selected.map(s => s.id)).toEqual(['saved-store']);
    expect(shown.name?.selected?.id).toBe('saved-name');
    expect(shown.item?.selectedItem?.id).toBe('saved-item');
  });

  it('keeps a store picked before the lookup answers (OMS-REG-RPT-10.50)', async () => {
    shown.stores?.onChange([store('picked-store')]);
    storeLookup.answer([store('saved-store')]);
    await settle();
    expect(shown.stores?.selected.map(s => s.id)).toEqual(['picked-store']);
    expect(submit()).toMatchObject({
      storeIds: JSON.stringify(['picked-store']),
    });
  });

  it('keeps a name picked before the lookup answers', async () => {
    shown.name?.onSelect(name('picked-name'));
    nameLookup.answer(name('saved-name'));
    await settle();
    expect(shown.name?.selected?.id).toBe('picked-name');
    expect(submit()).toMatchObject({ customerId: 'picked-name' });
  });

  it('keeps an item picked before the lookup answers, with its name', async () => {
    shown.item?.onSelect(item('picked-item', 'Picked item'));
    itemLookup.answer(item('saved-item', 'Saved item'));
    await settle();
    expect(shown.item?.selectedItem?.id).toBe('picked-item');
    expect(submit()).toMatchObject({
      itemId: 'picked-item',
      itemName: 'Picked item',
    });
  });
});
