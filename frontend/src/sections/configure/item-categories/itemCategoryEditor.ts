import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralItemCategoriesResult,
  InsertCentralItemCategoryResult,
  InsertCentralItemCategoryVariables,
  UpdateCentralItemCategoryResult,
  UpdateCentralItemCategoryVariables,
} from './itemCategories.generated';

/*
 * Configure › Item categories — the editor's logic, pure so it is pinned by
 * tests (itemCategoryEditor.test.ts): the tree (each category's path, the
 * parents a category may take), the draft, what each save sends, and where
 * each rule the server can name shows its message. Units' shape
 * (units/unitEditor.ts).
 *
 * The server has no delete: `isDeleted` marks a category deleted and keeps it,
 * so the items in it can still name it. The screen calls that inactive, as
 * the other Configure lists do, and makes one active again the same way.
 */

export type Category =
  CentralItemCategoriesResult['centralServer']['itemCategory']['categories']['nodes'][number];

type InsertCategoryInput = InsertCentralItemCategoryVariables['input'];

/** The fields the dialog edits: the insert input with the optional ones
 *  always present, and whether it is active (a new category is). */
export type CategoryDraft = Omit<
  InsertCategoryInput,
  'description' | 'parentId'
> & {
  description: string;
  parentId: string | null;
  isActive: boolean;
};

/** The form's fields a rule's message can go beside. */
export type CategoryField = 'name' | 'description' | 'parentId';

/** Between the names in a category's path. */
const PATH_SEPARATOR = ' › ';

/** Each category by id, for walking up to the parents. */
export const categoriesById = (
  categories: readonly Category[]
): Map<string, Category> =>
  new Map(categories.map(category => [category.id, category]));

/** The categories from the top of the tree down to this one. A parent that is
 *  missing ends the walk; a loop in saved data is walked once. */
const ancestry = (
  category: Category,
  byId: ReadonlyMap<string, Category>
): Category[] => {
  const line: Category[] = [category];
  const seen = new Set([category.id]);
  let parentId = category.parentId;
  while (parentId && !seen.has(parentId)) {
    const parent = byId.get(parentId);
    if (!parent) break;
    line.unshift(parent);
    seen.add(parent.id);
    parentId = parent.parentId;
  }
  return line;
};

/** "Medicines › Antibiotics › Penicillins": tells apart two categories with
 *  the same name under different parents. */
export const categoryPath = (
  category: Category,
  byId: ReadonlyMap<string, Category>
): string =>
  ancestry(category, byId)
    .map(each => each.name)
    .join(PATH_SEPARATOR);

/** The categories in the order the list shows them: by path, so each one
 *  sits under its parent. */
export const sortedCategories = (
  categories: readonly Category[]
): Category[] => {
  const byId = categoriesById(categories);
  const paths = new Map(
    categories.map(category => [category.id, categoryPath(category, byId)])
  );
  return [...categories].sort((a, b) =>
    (paths.get(a.id) ?? '').localeCompare(paths.get(b.id) ?? '', undefined, {
      sensitivity: 'base',
    })
  );
};

/** The categories this one may be put under: active ones, other than itself
 *  and the categories under it (either would make a loop, which the server
 *  refuses as CentralCategoryParentLoop). `categoryId` is absent for a new
 *  category, which has nothing under it yet. */
export const parentChoices = (
  categories: readonly Category[],
  categoryId?: string
): Category[] => {
  const byId = categoriesById(categories);
  return sortedCategories(categories).filter(
    candidate =>
      !candidate.isDeleted &&
      (categoryId === undefined ||
        !ancestry(candidate, byId).some(each => each.id === categoryId))
  );
};

export const newCategoryDraft = (id: string): CategoryDraft => ({
  id,
  name: '',
  description: '',
  parentId: null,
  isActive: true,
});

export const draftFromCategory = (category: Category): CategoryDraft => ({
  id: category.id,
  name: category.name,
  description: category.description ?? '',
  parentId: category.parentId ?? null,
  isActive: !category.isDeleted,
});

/** Save is offered once there is a name. The server checks it too
 *  (CentralCategoryNameRequired), and its answer shows beside the field. */
export const canSaveCategory = (draft: CategoryDraft): boolean =>
  draft.name.trim().length > 0;

/** A blank description is no description. */
const descriptionOf = (draft: CategoryDraft): string | null =>
  draft.description.trim() ? draft.description.trim() : null;

export const insertInput = (draft: CategoryDraft): InsertCategoryInput => ({
  id: draft.id,
  name: draft.name.trim(),
  description: descriptionOf(draft),
  parentId: draft.parentId,
});

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value. The description and parent are cleared by sending null. */
export const updateInput = (
  category: Category,
  draft: CategoryDraft
): UpdateCentralItemCategoryVariables['input'] => {
  const input: UpdateCentralItemCategoryVariables['input'] = {
    id: category.id,
  };
  const name = draft.name.trim();
  if (name !== category.name) input.name = name;
  const description = descriptionOf(draft);
  if (description !== (category.description ?? null))
    input.description = { value: description };
  if (draft.parentId !== (category.parentId ?? null))
    input.parentId = { value: draft.parentId };
  if (draft.isActive === category.isDeleted) input.isDeleted = !draft.isActive;
  return input;
};

type CategoryErrorTypename = ErrorTypename<
  InsertCentralItemCategoryResult['centralServer']['itemCategory']['insertCategory']
>;

/** Where each rule the server can name shows its message — one table, as
 *  insertCategory and updateCategory answer with the same errors. */
export const CATEGORY_RULES: Record<
  CategoryErrorTypename,
  ErrorRule<CategoryField>
> = {
  CentralCategoryNameRequired: {
    field: 'name',
    messageKey: 'configure.item-categories.name-required',
  },
  UniqueValueViolation: {
    field: 'name',
    messageKey: 'configure.item-categories.name-taken',
  },
  CentralCategoryParentDoesNotExist: {
    field: 'parentId',
    messageKey: 'configure.item-categories.parent-missing',
  },
  CentralCategoryParentLoop: {
    field: 'parentId',
    messageKey: 'configure.item-categories.parent-loop',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.item-categories.already-exists',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.item-categories.not-found',
  },
};

export const insertCategoryOutcome = (
  result: GraphqlResult<InsertCentralItemCategoryResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemCategory.insertCategory,
    CATEGORY_RULES
  );

export const updateCategoryOutcome = (
  result: GraphqlResult<UpdateCentralItemCategoryResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.itemCategory.updateCategory,
    CATEGORY_RULES
  );
