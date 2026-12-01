import { createRoot } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { setDictionaries, setLocale } from '@/intl/intl';
import commonEn from '@/intl/locales/en/common.json';
import type { ImportResponse } from './importItems';
import type { MasterListItem } from './masterListAdd';
import {
  createMasterListWindow,
  masterListCounts,
  type MasterListWindowOptions,
} from './masterListWindowState';

setDictionaries({ en: commonEn });
setLocale('en');

/*
 * The master list window's state (spec/procurement/items ui-surface I5):
 * choosing a list, and what the window does with the server's answer when
 * it adds the list. The reads and the send are stand-ins.
 */

const item = (id: string): MasterListItem => ({
  id,
  code: id.toUpperCase(),
  name: `Item ${id}`,
  type: 'STOCK',
});

const windowWith = (options: Partial<MasterListWindowOptions> = {}) => {
  const onAdded = vi.fn();
  const refetch = vi.fn();
  const refetchTender = vi.fn();
  let n = 0;
  const state = createRoot(() =>
    createMasterListWindow({
      storeId: 'store-1',
      tenderId: 'tender-1',
      lines: () => [],
      onAdded,
      refetch,
      refetchTender,
      loadItems: async () => [item('a'), item('b')],
      listName: () => 'District Store',
      newId: () => `line-${++n}`,
      ...options,
    })
  );
  return { state, onAdded, refetch, refetchTender };
};

const refused = (
  error: 'TenderNotInPlanning' | 'RecordBelongsToAnotherStore'
): ImportResponse => ({
  __typename: 'ImportTenderLinesError',
  error: { __typename: error, description: '' },
});

describe('OMS-REG-PRCM-ITM-13.2 the window says what the chosen list adds, for the list chosen last', () => {
  it('reads the chosen list into what it adds', async () => {
    const { state } = windowWith();
    await state.choose('list-1');
    expect(state.count()).toBe(2);
    expect(state.read()?.name).toBe('District Store');
  });

  it('drops a reply for a list that is no longer chosen', async () => {
    let answerFirst: (items: MasterListItem[]) => void = () => undefined;
    const { state } = windowWith({
      loadItems: (_storeId, masterListId) =>
        masterListId === 'list-1'
          ? new Promise(resolve => (answerFirst = resolve))
          : Promise.resolve([item('c')]),
    });
    const first = state.choose('list-1');
    await state.choose('list-2');
    answerFirst([item('a'), item('b')]);
    await first;
    expect(state.listId()).toBe('list-2');
    expect(state.read()?.adding.map(added => added.item.id)).toEqual(['c']);
  });
});

describe("OMS-REG-PRCM-ITM-13.1 the window offers the store's master lists", () => {
  it('asks for a list in the empty field', () => {
    expect(commonEn['placeholder.choose-a-list']).toBe('Choose a list');
  });
});

describe('OMS-REG-PRCM-ITM-13.2 the counts above the table are plain lines of text, before anything is added', () => {
  const adding = (...ids: string[]) =>
    ids.map(id => ({ id: `line-${id}`, item: item(id) }));

  it('says how many it adds, then that the lines have no quantities', () => {
    expect(
      masterListCounts({ adding: adding('a', 'b'), skipping: [] })
    ).toEqual([
      '2 items to add.',
      'The items are added without quantities. Enter them on each line before you confirm the tender.',
    ]);
  });

  it('names the items already on the tender between the two, without a contraction', () => {
    expect(
      masterListCounts({
        adding: adding('a'),
        skipping: [item('b'), item('c')],
      })
    ).toEqual([
      '1 item to add.',
      '2 items already on the tender are not added again.',
      'The items are added without quantities. Enter them on each line before you confirm the tender.',
    ]);
    expect(
      masterListCounts({ adding: adding('a'), skipping: [item('b')] })?.[1]
    ).toBe('1 item already on the tender is not added again.');
  });

  it('has no counts when there is nothing to add, which the window says in a notice instead', () => {
    expect(
      masterListCounts({ adding: [], skipping: [item('a')] })
    ).toBeUndefined();
  });
});

describe('OMS-REG-PRCM-ITM-13.8 a refusal is shown in the window and nothing is added', () => {
  it('re-reads the tender when it has left Planning', async () => {
    const { state, onAdded, refetchTender, refetch } = windowWith({
      send: async () => refused('TenderNotInPlanning'),
    });
    await state.choose('list-1');
    await state.add();
    expect(onAdded).not.toHaveBeenCalled();
    expect(refetchTender).toHaveBeenCalledOnce();
    expect(refetch).not.toHaveBeenCalled();
    expect(state.refusal()).toBe(
      'The tender is no longer in Planning, so only the internal comment can change.'
    );
    expect(state.busy()).toBe(false);
  });

  it('re-reads the lines when an earlier attempt already added them', async () => {
    const { state, onAdded, refetch, refetchTender } = windowWith({
      send: async () => ({
        __typename: 'ImportTenderLinesError',
        error: {
          __typename: 'ImportTenderLineRejected',
          description: '',
          index: 0,
          id: 'line-1',
          error: { __typename: 'RecordAlreadyExist', description: '' },
        },
      }),
    });
    await state.choose('list-1');
    await state.add();
    expect(onAdded).not.toHaveBeenCalled();
    expect(refetch).toHaveBeenCalledOnce();
    expect(refetchTender).not.toHaveBeenCalled();
    expect(state.refusal()).toBeTruthy();
  });

  it('says so when the add did not go through, re-reading nothing', async () => {
    const { state, refetch, refetchTender } = windowWith({
      send: async () => undefined,
    });
    await state.choose('list-1');
    await state.add();
    expect(state.refusal()).toBe(commonEn['messages.unknown-error']);
    expect(refetch).not.toHaveBeenCalled();
    expect(refetchTender).not.toHaveBeenCalled();
  });

  it('sends the list as one import with its name, and reports where the lines went', async () => {
    const send = vi.fn(async (): Promise<ImportResponse> => ({
      __typename: 'TenderLineConnector',
      totalCount: 2,
      nodes: [
        { id: 'line-1', lineNumber: 1 },
        { id: 'line-2', lineNumber: 2 },
      ] as never,
    }));
    const { state, onAdded } = windowWith({ send });
    await state.choose('list-1');
    await state.add();
    expect(send).toHaveBeenCalledWith('store-1', {
      tenderId: 'tender-1',
      fileName: 'District Store',
      masterListName: 'District Store',
      lines: [
        { id: 'line-1', itemId: 'a' },
        { id: 'line-2', itemId: 'b' },
      ],
    });
    expect(onAdded).toHaveBeenCalledWith({
      kind: 'added',
      ids: ['line-1', 'line-2'],
      first: 1,
      last: 2,
    });
  });
});
