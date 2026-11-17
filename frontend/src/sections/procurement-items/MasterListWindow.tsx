import { createSignal, Match, Show, Switch, type Component } from 'solid-js';
import { t, tPlural } from '@/intl';
import { graphqlFetch } from '@/api/graphql';
import { generateUUID } from '@/uuid';
import { masterListsResource, MasterListSelect } from '@/domain/masterList';
import { Button } from '@/ui/elements/buttons/Button';
import { CancelButton } from '@/ui/elements/buttons/StandardButtons';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Dialog } from '@/ui/elements/feedback/Dialog';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getTextCell } from '@/ui/elements/table/tableHelpers';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import { createFocusTarget } from '@/ui/utils/createFocusTarget';
import { remToPx } from '@/ui/utils/rem';
import { importOutcome, type Added } from './importItems';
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
} from './tenderItems.generated';

export interface MasterListWindowProps {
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
  onClose: () => void;
}

/** A row of the window's table: an item, and whether it is skipped. */
type Row = { item: MasterListItem; skipped: boolean };

/** The chosen list's items, once read. */
type Chosen =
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
 * Add items from a master list (spec/procurement/items ui-surface I5): pick
 * one of the store's master lists, see how many items it adds and which it
 * skips because they are already on the tender, and add the rest as lines
 * without quantities, all or none.
 */
export const MasterListWindow: Component<MasterListWindowProps> = props => {
  const [listId, setListId] = createSignal<string>();
  const [chosen, setChosen] = createSignal<Chosen>();
  const [busy, setBusy] = createSignal(false);
  const [refusal, setRefusal] = createSignal<string>();
  const picker = createFocusTarget();

  // Each pick reads its list; a reply for a list no longer chosen is dropped.
  const choose = async (id: string | undefined) => {
    setListId(id);
    setRefusal(undefined);
    if (!id) return setChosen(undefined);
    setChosen({ kind: 'reading' });
    const result = await graphqlFetch(TenderMasterListItems, {
      storeId: props.storeId,
      masterListId: id,
    });
    if (listId() !== id) return;
    if (result.kind !== 'success') return setChosen({ kind: 'failed' });
    const split = splitMasterList(
      result.data.masterListLines.nodes.map(node => node.item),
      props.lines()
    );
    const name =
      masterListsResource.noSuspense().find(list => list.id === id)?.name ?? '';
    setChosen({
      kind: 'read',
      name,
      adding: split.adding.map(item => ({ id: generateUUID(), item })),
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
      props.tenderId,
      list.name,
      list.adding.map(({ id, item }) => ({ id, itemId: item.id }))
    );
    const result = await graphqlFetch(ImportTenderLines, {
      storeId: props.storeId,
      input,
    });
    setBusy(false);
    const outcome = importOutcome(
      result.kind === 'success' ? result.data.importTenderLines : undefined,
      input.lines.map(line => line.id)
    );
    switch (outcome.kind) {
      case 'added':
        props.onAdded(outcome);
        return;
      case 'rejected':
        setRefusal(t(refusalKey(outcome.refused.error)));
        if (outcome.refused.error.__typename === 'RecordAlreadyExist')
          void props.refetch();
        return;
      case 'refused':
        setRefusal(t(outcome.key));
        if (outcome.leftPlanning) void props.refetchTender();
        return;
      case 'failed':
        setRefusal(t('messages.unknown-error'));
    }
  };

  const rows = (): Row[] => {
    const list = read();
    if (!list) return [];
    return [
      ...list.adding.map(({ item }) => ({ item, skipped: false })),
      ...list.skipping.map(item => ({ item, skipped: true })),
    ];
  };

  const columns: Column<Row, never>[] = [
    {
      c: { accessor: row => row.item.code, id: 'itemCode' },
      header: () => t('label.code'),
      ...getTextCell({ mono: true }),
      size: remToPx(8),
    },
    {
      c: { accessor: row => row.item.name, id: 'itemName' },
      header: () => t('label.item-name'),
      ...getTextCell({ headerPosition: 'primary', wrapLines: 2 }),
      size: remToPx(18),
    },
    {
      c: {
        accessor: row =>
          row.skipped
            ? t('tender.items.check-already-on-tender')
            : t('tender.items.master-list-to-add'),
        id: 'check',
      },
      header: () => t('tender.items.import-check'),
      ...getTextCell(),
      size: remToPx(14),
    },
  ];

  return (
    <Dialog
      open
      onClose={props.onClose}
      title={t('tender.items.master-list-title')}
      width="wide"
      testId="tender-items-master-list-window"
      initialFocus={picker}
      dismissable={!busy()}
      holdHeight={busy()}
      actions={
        <>
          <CancelButton
            data-testid="dialog-button-cancel"
            onClick={props.onClose}
          />
          <Button
            variant="primary"
            confirms="plain"
            data-testid="dialog-button-ok"
            disabled={count() === 0}
            loading={busy()}
            onClick={() => void add()}
          >
            {count() === 0
              ? t('tender.items.add-items')
              : tPlural('tender.items.add-n-items', count())}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <MasterListSelect
          label={t('label.master-list')}
          focusTarget={picker}
          inputTestId="tender-items-master-list-select"
          value={listId()}
          disabled={busy()}
          onChange={id => void choose(id ?? undefined)}
        />
        <Switch>
          <Match when={chosen()?.kind === 'reading'}>
            <Spinner center />
          </Match>
          <Match when={chosen()?.kind === 'failed'}>
            <Alert severity="error">{t('messages.unknown-error')}</Alert>
          </Match>
          <Match when={read()}>
            {list => (
              <>
                <Show
                  when={list().adding.length > 0}
                  fallback={
                    <Alert
                      severity="info"
                      testId="tender-items-master-list-summary"
                    >
                      {t('tender.items.master-list-all-on-tender')}
                    </Alert>
                  }
                >
                  <Alert
                    severity="success"
                    testId="tender-items-master-list-summary"
                  >
                    <Text>
                      {tPlural(
                        'tender.items.master-list-adding',
                        list().adding.length
                      )}
                    </Text>
                    <Show when={list().skipping.length > 0}>
                      <Text>
                        {tPlural(
                          'tender.items.master-list-skipping',
                          list().skipping.length
                        )}
                      </Text>
                    </Show>
                    <Text>{t('tender.items.master-list-no-quantities')}</Text>
                  </Alert>
                </Show>
                <Show when={refusal()}>
                  {message => (
                    <Alert
                      severity="error"
                      testId="tender-items-master-list-refusal"
                    >
                      {message()}
                    </Alert>
                  )}
                </Show>
                <DataTable
                  columns={columns}
                  rows={rows()}
                  rowKey={row => row.item.id}
                  showFullScreen={false}
                  rowTint={row => (row.skipped ? 'warning' : undefined)}
                  cardTone={row => (row.skipped ? 'warning' : undefined)}
                  emptyMessage=""
                />
              </>
            )}
          </Match>
        </Switch>
      </Stack>
    </Dialog>
  );
};
