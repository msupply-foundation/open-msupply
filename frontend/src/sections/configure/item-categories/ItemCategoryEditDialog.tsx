import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { generateUUID } from '@/uuid';
import { FieldRow } from '@/ui/elements/inputs/FieldRow';
import { TextField } from '@/ui/elements/inputs/TextField';
import { Combobox } from '@/ui/elements/selectors/Combobox';
import { RecordEditDialog } from '../shared/RecordEditDialog';
import { ActiveToggle } from '../shared/ActiveStatus';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  InsertCentralItemCategory,
  UpdateCentralItemCategory,
} from './itemCategories.generated';
import {
  canSaveCategory,
  categoriesById,
  categoryPath,
  draftFromCategory,
  insertCategoryOutcome,
  insertInput,
  newCategoryDraft,
  parentChoices,
  updateCategoryOutcome,
  updateInput,
  type Category,
  type CategoryDraft,
  type CategoryField,
} from './itemCategoryEditor';

/*
 * Add an item category, or change one: its name, description, the category
 * it sits under, and whether it is active (the server keeps an inactive one —
 * marked deleted — so the items in it still name it). Saved when the user
 * confirms; a rule the server names shows its message beside the field it
 * concerns.
 */
export const ItemCategoryEditDialog = (props: {
  storeId: string;
  /** The category being changed; absent to add one. */
  category?: Category;
  /** Every category, for the parent choices and their paths. */
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  // Seeded once: the owner mounts this only while open, so a rejected save
  // keeps what the user entered.
  const [draft, setDraft] = createSignal<CategoryDraft>(
    untrack(() =>
      props.category
        ? draftFromCategory(props.category)
        : newCategoryDraft(generateUUID())
    )
  );
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<
    { field: CategoryField | 'form'; message: string } | undefined
  >();
  const errorOn = (field: CategoryField | 'form') =>
    error()?.field === field ? error()?.message : undefined;
  const update = (patch: Partial<CategoryDraft>) => {
    setDraft({ ...draft(), ...patch });
    // Changing the field a message is about clears it.
    const field = error()?.field;
    if (field && field !== 'form' && field in patch) setError(undefined);
  };

  // Rebuilt only when the list is re-read, never as the user types.
  const byId = createMemo(() => categoriesById(props.categories));
  const choices = createMemo(() =>
    parentChoices(props.categories, props.category?.id)
  );
  const pathOf = (category: Category) => categoryPath(category, byId());
  // The saved parent, even when it is no longer a choice (made inactive since),
  // so the field still names it.
  const currentParent = () => {
    const parentId = draft().parentId;
    return parentId ? byId().get(parentId) : undefined;
  };

  const show = (outcome: SaveOutcome<CategoryField>) => {
    switch (outcome.kind) {
      case 'saved':
        props.onSaved();
        return;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.item-categories.error-saving')} ${outcome.description}`,
        });
        return;
      case 'failed':
        // Already shown by the global modal; what was entered stays.
        return;
    }
  };

  const save = async () => {
    if (saving() || !canSaveCategory(draft())) return;
    setSaving(true);
    setError(undefined);
    const category = props.category;
    const outcome = category
      ? updateCategoryOutcome(
          await graphqlFetch(UpdateCentralItemCategory, {
            storeId: props.storeId,
            input: updateInput(category, draft()),
          })
        )
      : insertCategoryOutcome(
          await graphqlFetch(InsertCentralItemCategory, {
            storeId: props.storeId,
            input: insertInput(draft()),
          })
        );
    setSaving(false);
    show(outcome);
  };

  return (
    <RecordEditDialog
      title={
        props.category
          ? t('configure.item-categories.edit')
          : t('configure.item-categories.add')
      }
      testId="item-category-edit-modal"
      saving={saving()}
      canSave={canSaveCategory(draft())}
      error={errorOn('form')}
      errorTestId="item-category-save-error"
      onSave={() => void save()}
      onClose={props.onClose}
    >
      <FieldRow label={t('label.name')} required>
        <TextField
          label={t('label.name')}
          hideLabel
          required
          width="full"
          data-testid="item-category-name-input"
          errorTestId="item-category-name-error"
          disabled={saving()}
          value={draft().name}
          error={errorOn('name')}
          onInput={e => update({ name: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('label.description')}>
        <TextField
          label={t('label.description')}
          hideLabel
          width="full"
          data-testid="item-category-description-input"
          disabled={saving()}
          value={draft().description}
          error={errorOn('description')}
          onInput={e => update({ description: e.currentTarget.value })}
        />
      </FieldRow>
      <FieldRow label={t('configure.item-categories.parent')}>
        <Combobox
          label={t('configure.item-categories.parent')}
          hideLabel
          width="full"
          items={choices()}
          itemToString={pathOf}
          itemToValue={category => category.id}
          value={draft().parentId ?? undefined}
          selectedItem={currentParent()}
          placeholder={t('configure.item-categories.no-parent')}
          inputTestId="item-category-parent-input"
          errorTestId="item-category-parent-error"
          disabled={saving()}
          error={errorOn('parentId')}
          onChange={parent => update({ parentId: parent?.id ?? null })}
        />
      </FieldRow>
      <Show when={props.category}>
        <ActiveToggle
          testId="item-category-active-toggle"
          disabled={saving()}
          checked={draft().isActive}
          onChange={isActive => update({ isActive })}
          help={t('configure.item-categories.inactive-help')}
        />
      </Show>
    </RecordEditDialog>
  );
};
