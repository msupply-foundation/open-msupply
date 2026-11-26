import { Match, mergeProps, Show, Switch, type Component } from 'solid-js';
import { t, tPlural } from '@/intl';
import { MasterListSelect } from '@/domain/masterList';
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
import type { MasterListItem } from './masterListAdd';
import {
  createMasterListWindow,
  type MasterListWindowOptions,
} from './masterListWindowState';
import { useWindowSaves } from '../procurement/frame/windowSaves';

export interface MasterListWindowProps extends MasterListWindowOptions {
  onClose: () => void;
}

/** A row of the window's table: an item, and whether it is skipped. */
type Row = { item: MasterListItem; skipped: boolean };

/**
 * Add items from a master list (spec/procurement/items ui-surface I5): pick
 * one of the store's master lists, see how many items it adds and which it
 * skips because they are already on the tender, and add the rest as lines
 * without quantities, all or none. The window's state is
 * masterListWindowState.ts's.
 */
export const MasterListWindow: Component<MasterListWindowProps> = props => {
  const options = mergeProps(props, {
    track: useWindowSaves('items:master-list'),
  });
  const state = createMasterListWindow(options);
  const { listId, chosen, read, count, busy, refusal, choose, add } = state;
  const picker = createFocusTarget();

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
