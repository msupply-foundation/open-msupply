import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { MultiSelect } from '@/ui/elements/selectors/MultiSelect';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { Text } from '@/ui/elements/typography/Text';
import { Stack } from '@/ui/layout/Stack/Stack';
import {
  AssignCentralItemCategory,
  UnassignCentralItemCategory,
} from './itemLinks.generated';
import {
  assignCategoryOutcome,
  categoryChanges,
  categoryOptions,
  unassignCategoryOutcome,
  type CategoryOption,
} from './itemLinksEditor';
import type { CentralItem } from './itemEditor';
import { CardEditActions, createCardError, ItemCard } from './ItemCard';

const CATEGORY_FIELDS = ['categories'] as const;

/*
 * The categories the item is in. Edited in place: pick the categories, and
 * Save puts the item in the new ones and takes it out of the rest, one
 * category at a time (each is its own record on the server).
 */
export const CategoriesCard = (props: {
  storeId: string;
  item: CentralItem;
  categories: CategoryOption[];
  editing: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSaved: () => void;
}) => (
  <ItemCard
    title={t('configure.items.categories')}
    testId="item-categories-card"
    canEdit={props.canEdit}
    onEdit={props.onEdit}
  >
    <Show
      when={props.editing}
      fallback={
        <Show
          when={props.item.categories.length > 0}
          fallback={
            <Text variant="bodySmall">
              {t('configure.items.no-categories')}
            </Text>
          }
        >
          <Stack gap="sm" data-testid="item-categories-list">
            <For each={props.item.categories}>
              {category => (
                <span>
                  {category.name}{' '}
                  <Show when={category.isDeleted}>
                    <StatusBadge
                      label={t('configure.items.category-deleted')}
                      tone="neutral"
                    />
                  </Show>
                </span>
              )}
            </For>
          </Stack>
        </Show>
      }
    >
      <CategoriesEditor
        storeId={props.storeId}
        item={props.item}
        categories={props.categories}
        onClose={props.onClose}
        onSaved={props.onSaved}
      />
    </Show>
  </ItemCard>
);

const CategoriesEditor = (props: {
  storeId: string;
  item: CentralItem;
  categories: CategoryOption[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  const assignedIds = untrack(() => props.item.categories.map(c => c.id));
  const [wanted, setWanted] = createSignal<string[]>(assignedIds);
  const [saving, setSaving] = createSignal(false);
  const errors = createCardError(CATEGORY_FIELDS);
  // A memo: the picker's items keep their identity while the user picks.
  const options = createMemo(() =>
    categoryOptions(props.categories, assignedIds)
  );

  const save = async () => {
    if (saving()) return;
    const { assign, unassign } = categoryChanges(assignedIds, wanted());
    setSaving(true);
    errors.clear();
    // One at a time, stopping at the first refusal: what was saved before it
    // shows once the item is read again.
    let ok = true;
    let changed = false;
    for (const categoryId of assign) {
      const input = { itemId: props.item.id, categoryId };
      ok = errors.show(
        assignCategoryOutcome(
          await graphqlFetch(AssignCentralItemCategory, {
            storeId: props.storeId,
            input,
          })
        )
      );
      if (!ok) break;
      changed = true;
    }
    if (ok) {
      for (const categoryId of unassign) {
        const input = { itemId: props.item.id, categoryId };
        ok = errors.show(
          unassignCategoryOutcome(
            await graphqlFetch(UnassignCentralItemCategory, {
              storeId: props.storeId,
              input,
            })
          )
        );
        if (!ok) break;
        changed = true;
      }
    }
    setSaving(false);
    if (ok) {
      if (changed) props.onSaved();
      else props.onClose();
    }
  };

  return (
    <>
      <MultiSelect
        label={t('configure.items.categories')}
        hideLabel
        inputTestId="item-categories-select"
        errorTestId="item-categories-error"
        disabled={saving()}
        items={options()}
        itemToString={category => category.name}
        itemToValue={category => category.id}
        selectedItems={options().filter(category =>
          wanted().includes(category.id)
        )}
        error={errors.errorOn('categories')}
        onChange={items => {
          setWanted(items.map(category => category.id));
          errors.touched(['categories']);
        }}
      />
      <CardEditActions
        testId="item-categories"
        saving={saving()}
        canSave
        error={errors.errorOn('form')}
        onCancel={props.onClose}
        onSave={() => void save()}
      />
    </>
  );
};
