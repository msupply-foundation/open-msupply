import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import { getTextCell } from '@/ui/elements/table/tableHelpers';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralItemCategories } from './itemCategories.generated';
import {
  categoriesById,
  categoryPath,
  sortedCategories,
  type Category,
} from './itemCategoryEditor';
import { ItemCategoryEditDialog } from './ItemCategoryEditDialog';

/*
 * Configure › Master data › Item categories (#3326) — every category an item
 * can be put in, inactive ones too, each under its parent (the list is in
 * tree order, and the Parent column names the full path). Add one, or open
 * one to change its name, description and parent, or to make it inactive or
 * active again (the server keeps an inactive category, marked deleted, so the
 * items in it still name it). Each change is saved when the user confirms
 * it. Putting items in categories is on the item's own page.
 *
 * Reached only on a central server that owns its central data, by a user with
 * EDIT_CENTRAL_DATA here (the registry's gate); the server checks it again.
 */
const ItemCategoriesPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; a category = changing that one.
  const [editing, setEditing] = createSignal<Category | null | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralItemCategories, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.itemCategory.categories
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind the open dialog after a save.
  const all = createMemo(() => gated(data)?.nodes ?? []);
  const categories = createMemo(() => sortedCategories(all()));
  const byId = createMemo(() => categoriesById(all()));
  const parentPath = (category: Category): string => {
    const parent = category.parentId
      ? byId().get(category.parentId)
      : undefined;
    return parent ? categoryPath(parent, byId()) : '';
  };

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'configure.item-categories.add', run: openAdd });

  const columns = (): Column<Category, never>[] => [
    {
      c: { key: 'name' },
      header: () => t('label.name'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { accessor: parentPath, id: 'parent' },
      header: () => t('configure.item-categories.parent'),
      ...getTextCell(),
    },
    {
      c: { accessor: row => row.description ?? '', id: 'description' },
      header: () => t('label.description'),
      ...getTextCell(),
    },
    {
      c: { accessor: row => !row.isDeleted, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <ActiveStatusBadge isActive={!ctx.row.original.isDeleted} />,
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('configure.page.item-categories')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-item-category-button"
          onClick={openAdd}
        >
          {t('configure.item-categories.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={categories()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={category => setEditing(category)}
        emptyMessage={t('configure.item-categories.empty')}
      />
      <Show when={editing() !== undefined}>
        <ItemCategoryEditDialog
          storeId={params.storeId}
          category={editing() ?? undefined}
          categories={all()}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void refetch();
          }}
        />
      </Show>
    </ConfigurePageFrame>
  );
};

export default ItemCategoriesPage;
