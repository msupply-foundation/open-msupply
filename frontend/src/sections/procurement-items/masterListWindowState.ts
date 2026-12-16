import { createSignal } from 'solid-js';
import { t, tPlural } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { generateUUID } from '@/uuid';
import { masterListsResource } from '@/domain/masterList';
import { importOutcome, type Added, type ImportResponse } from './importItems';
import type { TenderLine } from './itemsList';
import { refusalKey } from './lineWindow';
import {
  masterListInput,
  splitMasterList,
  type MasterListItem,
} from './masterListAdd';
import {
  ImportTenderLines,
  TenderMasterListItems,
  type ImportTenderLinesVariables,
} from './tenderItems.generated';

export interface MasterListWindowOptions {
  storeId: string;
  tenderId: string;
  /** The tender's lines, for the items already on it. */
  lines: () => readonly Pick<TenderLine, 'itemId'>[];
  /** The lines were added. */
  onAdded: (added: Added) => void;
  /** An earlier attempt did add the lines, so the list is re-read. */
  refetch: () => unknown;
  /** The tender left Planning while the window was open. */
  refetchTender: () => unknown;
  /**
   * A master list's items, or `undefined` on a failure. The
   * masterListLines query by default.
   */
  loadItems?: (
    storeId: string,
    masterListId: string
  ) => Promise<readonly MasterListItem[] | undefined>;
  /** A master list's name, for the log. The store's list cache by default. */
  listName?: (masterListId: string) => string;
  /**
   * Sends the import; `undefined` when it did not go through. The
   * importTenderLines operation by default.
   */
  send?: (
    storeId: string,
    input: ImportTenderLinesVariables['input']
  ) => Promise<ImportResponse | undefined>;
  /** A new line id; a UUID by default. */
  newId?: () => string;
}

/** The chosen list's items, once read. */
export type Chosen =
  | { kind: 'reading' }
  | { kind: 'failed' }
  | {
      kind: 'read';
      name: string;
      /** The items to add, each with the new line's id. */
      adding: { id: string; item: MasterListItem }[];
      skipping: MasterListItem[];
    };

/**
 * What adding the chosen list would do, one line each, shown above its table
 * as plain text (ui-surface I5 › layout): not a success banner, because
 * nothing is added until Add is pressed, and a banner's tick would read as if
 * it had been. `undefined` when there is nothing to add, which the window
 * says in an info notice instead.
 */
export const masterListCounts = (
  list: Pick<Extract<Chosen, { kind: 'read' }>, 'adding' | 'skipping'>
): string[] | undefined =>
  list.adding.length === 0
    ? undefined
    : [
        tPlural('tender.items.master-list-adding', list.adding.length),
        ...(list.skipping.length > 0
          ? [tPlural('tender.items.master-list-skipping', list.skipping.length)]
          : []),
        t('tender.items.master-list-no-quantities'),
      ];

const fetchListItems = async (storeId: string, masterListId: string) => {
  const result = await graphqlFetch(TenderMasterListItems, {
    storeId,
    masterListId,
  });
  return result.kind === 'success'
    ? result.data.masterListLines.nodes.map(node => node.item)
    : undefined;
};

const sendImport = async (
  storeId: string,
  input: ImportTenderLinesVariables['input']
) => {
  const result = await graphqlFetch(ImportTenderLines, { storeId, input });
  return result.kind === 'success' ? result.data.importTenderLines : undefined;
};

const cachedListName = (masterListId: string) =>
  masterListsResource.noSuspense().find(list => list.id === masterListId)
    ?.name ?? '';

/**
 * The master list window's state (spec/procurement/items ui-surface I5): the
 * chosen list, what it adds and skips, and adding it. A reply for a list no
 * longer chosen is dropped. A refusal is shown in the window: a tender that
 * left Planning is re-read for its status, and lines an earlier attempt
 * already added are re-read into the list.
 */
export const createMasterListWindow = (options: MasterListWindowOptions) => {
  const loadItems = options.loadItems ?? fetchListItems;
  const listName = options.listName ?? cachedListName;
  const send = options.send ?? sendImport;
  const newId = options.newId ?? generateUUID;

  const [listId, setListId] = createSignal<string>();
  const [chosen, setChosen] = createSignal<Chosen>();
  const [busy, setBusy] = createSignal(false);
  const [refusal, setRefusal] = createSignal<string>();

  const choose = async (id: string | undefined) => {
    setListId(id);
    setRefusal(undefined);
    if (!id) return setChosen(undefined);
    setChosen({ kind: 'reading' });
    const items = await loadItems(options.storeId, id);
    if (listId() !== id) return;
    if (!items) return setChosen({ kind: 'failed' });
    const split = splitMasterList(items, options.lines());
    setChosen({
      kind: 'read',
      name: listName(id),
      adding: split.adding.map(item => ({ id: newId(), item })),
      skipping: split.skipping,
    });
  };

  const read = () => {
    const current = chosen();
    return current?.kind === 'read' ? current : undefined;
  };
  const count = () => read()?.adding.length ?? 0;

  const add = async () => {
    const list = read();
    if (!list || busy() || count() === 0) return;
    setBusy(true);
    setRefusal(undefined);
    const input = masterListInput(
      options.tenderId,
      list.name,
      list.adding.map(({ id, item }) => ({ id, itemId: item.id }))
    );
    const response = await send(options.storeId, input);
    setBusy(false);
    const outcome = importOutcome(
      response,
      input.lines.map(line => line.id)
    );
    switch (outcome.kind) {
      case 'added':
        options.onAdded(outcome);
        return;
      case 'rejected':
        setRefusal(t(refusalKey(outcome.refused.error)));
        if (outcome.refused.error.__typename === 'RecordAlreadyExist')
          void options.refetch();
        return;
      case 'refused':
        setRefusal(t(outcome.key));
        if (outcome.leftPlanning) void options.refetchTender();
        return;
      case 'failed':
        setRefusal(t('messages.unknown-error'));
    }
  };

  return { listId, chosen, read, count, busy, refusal, choose, add };
};
