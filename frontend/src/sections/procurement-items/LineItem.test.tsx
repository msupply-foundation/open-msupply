/* eslint-disable solid/reactivity -- the stand-ins read their props
 * directly: it records what they were given, which is the assertion here. */
import { createRoot, createSignal } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';

/*
 * A new line's item in the line window (spec/procurement/items ui-surface I2,
 * spec/procurement/ui-surface S5; OMS-REG-PRCM-ITM-02.6). The search and the
 * labelled value are stand-ins that keep their props, so this runs without a
 * DOM and reads which of the two the window shows.
 */

// A child as the DOM would resolve it: accessors read, arrays flattened.
const flat = (value: unknown): unknown[] =>
  typeof value === 'function'
    ? flat((value as () => unknown)())
    : Array.isArray(value)
      ? value.flatMap(flat)
      : value === undefined || value === null
        ? []
        : [value];

vi.mock('@/domain/item', () => ({
  ItemSearch: (props: { disabled?: boolean }): unknown => ({
    kind: 'search',
    disabled: props.disabled,
  }),
}));
vi.mock('@/ui/elements/typography/LabelledValue', () => ({
  LabelledValue: (props: {
    label: string;
    variant?: string;
    children?: unknown;
  }): unknown => ({
    kind: 'value',
    label: props.label,
    variant: props.variant,
    text: flat(props.children).join(''),
  }),
}));

import { t } from '@/intl';
import type { TenderStatus } from '../procurement/frame/tenderSteps';
import { createLineWindow, type LineSave, type PickedItem } from './lineWindow';
import { LineItem } from './LineItem';

const amoxicillin: PickedItem = {
  id: 'item-1',
  code: 'AMX250',
  name: 'Amoxicillin 250mg',
  unitName: 'capsule',
};

const newLine = (initial: TenderStatus) => {
  const [status, setStatus] = createSignal<TenderStatus>(initial);
  const state = createRoot(() =>
    createLineWindow({
      line: undefined,
      createLineId: () => 'new-line',
      tenderId: 'tender-1',
      lineCount: () => 0,
      loadHistory: () => Promise.resolve(undefined),
      status,
      canMutate: () => true,
      neighbour: () => undefined,
      lineById: () => undefined,
      onClose: vi.fn(),
      save: vi.fn((_request: LineSave) => {
        setStatus('CONFIRMED');
        return Promise.resolve({
          kind: 'refused' as const,
          refusal: {
            __typename: 'TenderNotInPlanning' as const,
            description: 'The tender is not in Planning',
          },
        });
      }),
    })
  );
  const shown = () =>
    createRoot(() =>
      flat(
        LineItem({
          storeId: 'store-1',
          focusTarget: {} as never,
          state,
        })
      )
    );
  return { state, shown };
};

describe('OMS-REG-PRCM-ITM-02.6 a new line’s item is a read-only value once the tender has left Planning', () => {
  it('is the search in Planning', () => {
    const { state, shown } = newLine('PLANNING');
    state.pickItem(amoxicillin);
    expect(shown()).toEqual([{ kind: 'search', disabled: false }]);
  });

  it('is a labelled value with the code and name, and no search, once the refusal has moved the tender on', async () => {
    const { state, shown } = newLine('PLANNING');
    state.pickItem(amoxicillin);
    await state.ok();
    expect(shown()).toEqual([
      {
        kind: 'value',
        label: t('label.item'),
        variant: 'field',
        text: 'AMX250 - Amoxicillin 250mg',
      },
    ]);
  });

  it('is a labelled value from the start when the tender is not in Planning', () => {
    const { state, shown } = newLine('CONFIRMED');
    state.pickItem(amoxicillin);
    expect(shown()).toEqual([
      expect.objectContaining({
        kind: 'value',
        text: 'AMX250 - Amoxicillin 250mg',
      }),
    ]);
  });
});
