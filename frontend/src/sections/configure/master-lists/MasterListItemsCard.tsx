import { createMemo, createResource, createSignal, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { IconButton } from '@/ui/elements/buttons/IconButton';
import { SearchField } from '@/ui/elements/inputs/SearchField';
import { AsyncCombobox } from '@/ui/elements/selectors/AsyncCombobox';
import {
  DataTable,
  type Column,
  type SortState,
} from '@/ui/elements/table/DataTable';
import {
  getCellDefinition,
  getCurrencyCell,
} from '@/ui/elements/table/tableHelpers';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { HStack } from '@/ui/layout/Stack/HStack';
import { EditIcon, TrashIcon } from '@/ui/icons';
import {
  CentralMasterListLines,
  DeleteCentralMasterListLine,
  InsertCentralMasterListLine,
  MasterListItemOptions,
  type MasterListItemOptionsResult,
} from './masterLists.generated';
import {
  deleteLineOutcome,
  initialLinesView,
  insertLineInput,
  insertLineOutcome,
  linesVariables,
  offsetAfterRemoval,
  type LineField,
  type LineSortKey,
  type LinesView,
  type MasterListLine,
} from './masterListContents';
import { createFieldErrors } from './fieldErrors';
import { LinePriceDialog } from './LinePriceDialog';

type ItemOption =
  MasterListItemOptionsResult['centralServer']['item']['items']['nodes'][number];

const ITEM_OPTIONS_PAGE = 30;

/*
 * The items on a master list (its lines): a page at a time, searched by code
 * or name and sorted on the server (a list can hold thousands). Add item
 * searches every active item and adds the one picked; each line's price per
 * unit is set in a small dialog; Remove takes the item off this list only,
 * after a confirmation. Each change is saved at once and the page reloads.
 */
export const MasterListItemsCard = (props: {
  storeId: string;
  masterListId: string;
  /** A line was added or removed: the page reloads the list's counts. */
  onChanged: () => void;
}) => {
  const [view, setView] = createSignal<LinesView>(initialLinesView());
  const [busy, setBusy] = createSignal(false);
  const [pricing, setPricing] = createSignal<MasterListLine | undefined>();
  const [removing, setRemoving] = createSignal<MasterListLine | undefined>();
  const errors = createFieldErrors<LineField>();

  const [data, { refetch }] = createResource(
    () => linesVariables(props.storeId, props.masterListId, view()),
    async variables => {
      const result = await graphqlFetch(CentralMasterListLines, variables);
      return result.kind === 'success'
        ? result.data.centralServer.masterList.masterListLines
        : undefined;
    }
  );
  // Non-suspending: this card refetches under an open page.
  const rows = () => gated(data)?.nodes ?? [];
  const total = () => gated(data)?.totalCount ?? 0;

  const fetchItems = async (search: string, offset: number) => {
    const result = await graphqlFetch(MasterListItemOptions, {
      storeId: props.storeId,
      page: { first: ITEM_OPTIONS_PAGE, offset },
      codeOrName: search.trim() || null,
    });
    return result.kind === 'success'
      ? result.data.centralServer.item.items
      : undefined;
  };

  const addItem = async (item: ItemOption | null) => {
    if (!item || busy()) return;
    setBusy(true);
    errors.clear();
    const saved = errors.show(
      insertLineOutcome(
        await graphqlFetch(InsertCentralMasterListLine, {
          storeId: props.storeId,
          input: insertLineInput(generateUUID(), props.masterListId, item.id),
        })
      ),
      // No price is sent on add: a price rule can only be the item's.
      field => (field === 'price' ? 'item' : field)
    );
    setBusy(false);
    if (saved) {
      void refetch();
      props.onChanged();
    }
  };

  const removeLine = async (line: MasterListLine) => {
    setRemoving(undefined);
    setBusy(true);
    errors.clear();
    const saved = errors.show(
      deleteLineOutcome(
        await graphqlFetch(DeleteCentralMasterListLine, {
          storeId: props.storeId,
          input: { id: line.id },
        })
      )
    );
    setBusy(false);
    if (saved) {
      const offset = offsetAfterRemoval(view(), total());
      if (offset !== view().offset) setView({ ...view(), offset });
      else void refetch();
      props.onChanged();
    }
  };

  const sort = (): SortState<LineSortKey> => view().sort;
  const onSort = (key: LineSortKey, desc: boolean) =>
    setView({ ...view(), sort: { key, desc }, offset: 0 });

  const columns = createMemo((): Column<MasterListLine, LineSortKey>[] => [
    {
      c: { key: 'itemCode' },
      sortKey: 'code',
      header: () => t('label.code'),
      ...getCellDefinition('code'),
    },
    {
      c: { key: 'itemName' },
      sortKey: 'name',
      header: () => t('label.name'),
      ...getCellDefinition('name', { headerPosition: 'primary' }),
    },
    {
      c: { accessor: row => row.unit ?? '', id: 'unit' },
      header: () => t('label.unit'),
      enableSorting: false,
      ...getCellDefinition('unit'),
    },
    {
      c: { key: 'pricePerUnit' },
      header: () => t('configure.master-lists.price-per-unit'),
      enableSorting: false,
      ...getCurrencyCell(),
    },
    {
      c: { accessor: row => row.id, id: 'actions' },
      header: () => t('label.actions'),
      enableSorting: false,
      cell: ctx => (
        <HStack gap="sm">
          <IconButton
            icon={<EditIcon />}
            size="small"
            label={t('configure.master-lists.edit-price', {
              item: ctx.row.original.itemName,
            })}
            data-testid="master-list-line-price-button"
            disabled={busy()}
            onClick={() => setPricing(ctx.row.original)}
          />
          <IconButton
            icon={<TrashIcon />}
            size="small"
            variant="danger"
            label={t('configure.master-lists.remove-item', {
              item: ctx.row.original.itemName,
            })}
            data-testid="master-list-line-remove-button"
            disabled={busy()}
            onClick={() => setRemoving(ctx.row.original)}
          />
        </HStack>
      ),
    },
  ]);

  return (
    <DetailCard
      title={t('items')}
      surface="panel"
      testId="master-list-items-card"
      actions={
        <AsyncCombobox<ItemOption>
          label={t('button.add-item')}
          hideLabel
          placeholder={t('button.add-item')}
          size="small"
          width="long"
          inputTestId="master-list-add-item-input"
          disabled={busy()}
          value=""
          fetchPage={fetchItems}
          itemToString={item => `${item.code} ${item.name}`}
          itemToValue={item => item.id}
          error={errors.errorOn('item')}
          onSelect={item => void addItem(item)}
        />
      }
    >
      <Show when={errors.errorOn('form')}>
        {message => (
          <Alert severity="error" testId="master-list-items-error">
            {message()}
          </Alert>
        )}
      </Show>
      <DataTable
        columns={columns()}
        rows={rows()}
        rowKey={row => row.id}
        loading={data.loading}
        minBodyRem={20}
        filters={
          <SearchField
            label={t('placeholder.search-by-name-or-code')}
            placeholder={t('placeholder.search-by-name-or-code')}
            data-testid="master-list-line-search-input"
            value={view().search}
            onSearch={search => setView({ ...view(), search, offset: 0 })}
          />
        }
        sort={sort()}
        onSort={onSort}
        emptyMessage={t('configure.master-lists.no-items')}
        pagination={{
          offset: view().offset,
          pageSize: view().pageSize,
          total: total(),
          onOffsetChange: offset => setView({ ...view(), offset }),
        }}
      />
      <Show when={pricing()}>
        {line => (
          <LinePriceDialog
            storeId={props.storeId}
            line={line()}
            onClose={() => setPricing(undefined)}
            onSaved={() => {
              setPricing(undefined);
              void refetch();
            }}
          />
        )}
      </Show>
      <ConfirmDialog
        open={removing() !== undefined}
        title={t('configure.master-lists.remove-item-title')}
        message={t('configure.master-lists.remove-item-message', {
          item: removing()?.itemName ?? '',
        })}
        confirmLabel={t('label.remove')}
        confirmVariant="danger"
        onClose={() => setRemoving(undefined)}
        onConfirm={() => {
          const line = removing();
          if (line) void removeLine(line);
        }}
      />
    </DetailCard>
  );
};
