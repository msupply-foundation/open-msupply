import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type { ErrorTypename } from '../shared/saveOutcome';
import type {
  InsertCentralItemCategoryResult,
  UpdateCentralItemCategoryResult,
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
  sortedCategories,
  updateCategoryOutcome,
  updateInput,
  type Category,
} from './itemCategoryEditor';

const medicines: Category = {
  id: 'medicines',
  name: 'Medicines',
  description: 'Everything dispensed',
  parentId: null,
  isDeleted: false,
};
const antibiotics: Category = {
  id: 'antibiotics',
  name: 'Antibiotics',
  description: null,
  parentId: 'medicines',
  isDeleted: false,
};
const penicillins: Category = {
  id: 'penicillins',
  name: 'Penicillins',
  description: null,
  parentId: 'antibiotics',
  isDeleted: false,
};
const consumables: Category = {
  id: 'consumables',
  name: 'Consumables',
  description: null,
  parentId: null,
  isDeleted: false,
};
const retired: Category = {
  id: 'retired',
  name: 'Retired',
  description: null,
  parentId: null,
  isDeleted: true,
};
const all = [penicillins, retired, consumables, antibiotics, medicines];

const insertResult = (
  insertCategory: InsertCentralItemCategoryResult['centralServer']['itemCategory']['insertCategory']
): GraphqlResult<InsertCentralItemCategoryResult> => ({
  kind: 'success',
  data: { centralServer: { itemCategory: { insertCategory } } },
});
const updateResult = (
  updateCategory: UpdateCentralItemCategoryResult['centralServer']['itemCategory']['updateCategory']
): GraphqlResult<UpdateCentralItemCategoryResult> => ({
  kind: 'success',
  data: { centralServer: { itemCategory: { updateCategory } } },
});
const rejected = (
  typename: ErrorTypename<
    InsertCentralItemCategoryResult['centralServer']['itemCategory']['insertCategory']
  >
) =>
  insertResult({
    __typename: 'CentralCategoryError',
    error: { __typename: typename, description: '' },
  });

describe('the tree', () => {
  it('names a category by its path from the top', () => {
    const byId = categoriesById(all);
    expect(categoryPath(penicillins, byId)).toBe(
      'Medicines › Antibiotics › Penicillins'
    );
    expect(categoryPath(medicines, byId)).toBe('Medicines');
  });

  it('stops at a parent that is missing', () => {
    const orphan = { ...antibiotics, parentId: 'gone' };
    expect(categoryPath(orphan, categoriesById([orphan]))).toBe('Antibiotics');
  });

  it('walks a loop in saved data only once', () => {
    const a: Category = { ...medicines, id: 'a', name: 'A', parentId: 'b' };
    const b: Category = { ...medicines, id: 'b', name: 'B', parentId: 'a' };
    expect(categoryPath(a, categoriesById([a, b]))).toBe('B › A');
  });

  it('lists each category under its parent', () => {
    expect(sortedCategories(all).map(category => category.id)).toEqual([
      'consumables',
      'medicines',
      'antibiotics',
      'penicillins',
      'retired',
    ]);
  });
});

describe('choosing a parent', () => {
  it('offers every active category to a new one', () => {
    expect(parentChoices(all).map(category => category.id)).toEqual([
      'consumables',
      'medicines',
      'antibiotics',
      'penicillins',
    ]);
  });

  it('never offers the category itself or one under it', () => {
    expect(
      parentChoices(all, 'antibiotics').map(category => category.id)
    ).toEqual(['consumables', 'medicines']);
  });

  it('never offers an inactive category', () => {
    expect(parentChoices(all).some(category => category.id === 'retired')).toBe(
      false
    );
  });
});

describe('adding a category', () => {
  it('needs a name that is not blank', () => {
    expect(canSaveCategory(newCategoryDraft('new'))).toBe(false);
    expect(canSaveCategory({ ...newCategoryDraft('new'), name: '  ' })).toBe(
      false
    );
    expect(
      canSaveCategory({ ...newCategoryDraft('new'), name: 'Vaccines' })
    ).toBe(true);
  });

  it('sends the trimmed name, no blank description, and the parent', () => {
    expect(
      insertInput({
        ...newCategoryDraft('new'),
        name: ' Cephalosporins ',
        description: ' ',
        parentId: 'antibiotics',
      })
    ).toEqual({
      id: 'new',
      name: 'Cephalosporins',
      description: null,
      parentId: 'antibiotics',
    });
  });

  it('sends no parent for a category at the top', () => {
    expect(
      insertInput({ ...newCategoryDraft('new'), name: 'Vaccines' }).parentId
    ).toBeNull();
  });
});

describe('changing a category', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(antibiotics, draftFromCategory(antibiotics))).toEqual({
      id: 'antibiotics',
    });
    expect(
      updateInput(antibiotics, {
        ...draftFromCategory(antibiotics),
        name: 'Anti-infectives',
      })
    ).toEqual({ id: 'antibiotics', name: 'Anti-infectives' });
  });

  it('moves a category to another parent, or to the top', () => {
    expect(
      updateInput(antibiotics, {
        ...draftFromCategory(antibiotics),
        parentId: 'consumables',
      })
    ).toEqual({ id: 'antibiotics', parentId: { value: 'consumables' } });
    expect(
      updateInput(antibiotics, {
        ...draftFromCategory(antibiotics),
        parentId: null,
      })
    ).toEqual({ id: 'antibiotics', parentId: { value: null } });
  });

  it('clears a description by sending it as null', () => {
    expect(
      updateInput(medicines, {
        ...draftFromCategory(medicines),
        description: '',
      })
    ).toEqual({ id: 'medicines', description: { value: null } });
  });

  it('makes a category inactive (deleted on the server), or active again', () => {
    expect(draftFromCategory(retired).isActive).toBe(false);
    expect(
      updateInput(medicines, {
        ...draftFromCategory(medicines),
        isActive: false,
      })
    ).toEqual({ id: 'medicines', isDeleted: true });
    expect(
      updateInput(retired, { ...draftFromCategory(retired), isActive: true })
    ).toEqual({ id: 'retired', isDeleted: false });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the category comes back', () => {
    expect(
      insertCategoryOutcome(
        insertResult({ __typename: 'CentralCategoryNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateCategoryOutcome(
        updateResult({ __typename: 'CentralCategoryNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts a missing or taken name beside the Name field', () => {
    expect(
      insertCategoryOutcome(rejected('CentralCategoryNameRequired'))
    ).toEqual({
      kind: 'rejected',
      field: 'name',
      messageKey: 'configure.item-categories.name-required',
    });
    expect(insertCategoryOutcome(rejected('UniqueValueViolation'))).toEqual({
      kind: 'rejected',
      field: 'name',
      messageKey: 'configure.item-categories.name-taken',
    });
  });

  it('puts a missing parent or a loop beside the Parent field', () => {
    expect(
      insertCategoryOutcome(rejected('CentralCategoryParentDoesNotExist'))
    ).toEqual({
      kind: 'rejected',
      field: 'parentId',
      messageKey: 'configure.item-categories.parent-missing',
    });
    expect(
      updateCategoryOutcome(
        updateResult({
          __typename: 'CentralCategoryError',
          error: { __typename: 'CentralCategoryParentLoop', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'parentId',
      messageKey: 'configure.item-categories.parent-loop',
    });
  });

  it('puts a rule about the whole category in the banner', () => {
    expect(insertCategoryOutcome(rejected('RecordAlreadyExist'))).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.item-categories.already-exists',
    });
    expect(
      updateCategoryOutcome(
        updateResult({
          __typename: 'CentralCategoryError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.item-categories.not-found',
    });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(updateCategoryOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});
