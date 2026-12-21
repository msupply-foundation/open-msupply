import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  DeleteCentralNameResult,
  InsertCentralNameResult,
  SetCentralNameVisibilityResult,
  UpdateCentralNameResult,
} from './customersSuppliers.generated';
import {
  canSaveDetails,
  canSaveNewName,
  changesSomething,
  contactDraft,
  contactUpdate,
  DEFAULT_LIST_STATE,
  deleteNameOutcome,
  detailsDraft,
  detailsUpdate,
  insertInput,
  insertNameOutcome,
  listVariables,
  marksOf,
  newNameDraft,
  roleFilterOf,
  rolesOf,
  storesMatching,
  termsDraft,
  termsUpdate,
  updateNameOutcome,
  visibilityInput,
  visibilityOutcome,
  withRole,
  withStore,
  type NameRecord,
  type StoreOption,
} from './nameEditor';

const acme: NameRecord = {
  id: 'name-1',
  code: 'ACME',
  name: 'Acme Medical',
  type: 'FACILITY',
  isCustomer: true,
  isSupplier: true,
  isManufacturer: false,
  isDonor: false,
  onHold: false,
  currencyId: null,
  phone: '555 1234',
  chargeCode: null,
  comment: 'Main supplier',
  country: null,
  address1: '1 High St',
  address2: null,
  email: null,
  website: null,
  hshCode: null,
  hshName: null,
  margin: 10,
  freightFactor: null,
  deletedDatetime: null,
  isStore: false,
  storeId: null,
  storeCount: 2,
};

const storeName: NameRecord = {
  ...acme,
  id: 'name-store',
  code: 'MAIN',
  name: 'Main store',
  type: 'STORE',
  isStore: true,
  storeId: 'store-1',
};

const updateResult = (
  updateName: UpdateCentralNameResult['centralServer']['name']['updateName']
): GraphqlResult<UpdateCentralNameResult> => ({
  kind: 'success',
  data: { centralServer: { name: { updateName } } },
});
const updateError = (
  __typename: Extract<
    UpdateCentralNameResult['centralServer']['name']['updateName'],
    { error: unknown }
  >['error']['__typename']
) =>
  updateNameOutcome(
    updateResult({
      __typename: 'UpdateCentralNameError',
      error: { __typename, description: 'server says' },
    })
  );

describe('the list', () => {
  it('asks for live names, a page at a time, sorted by name', () => {
    expect(listVariables('store-1', DEFAULT_LIST_STATE)).toEqual({
      storeId: 'store-1',
      page: { first: 50, offset: 0 },
      filter: { isDeleted: false },
      sort: { key: 'name', desc: false },
    });
  });

  it('narrows to the role shown and the trimmed search', () => {
    expect(
      listVariables('store-1', {
        ...DEFAULT_LIST_STATE,
        role: 'supplier',
        search: '  acme ',
      }).filter
    ).toEqual({ search: 'acme', isSupplier: true, isDeleted: false });
    expect(
      listVariables('store-1', { ...DEFAULT_LIST_STATE, role: 'donor' }).filter
    ).toEqual({ isDonor: true, isDeleted: false });
    expect(
      listVariables('store-1', { ...DEFAULT_LIST_STATE, role: 'manufacturer' })
        .filter
    ).toEqual({ isManufacturer: true, isDeleted: false });
  });

  it('includes deleted names only when asked', () => {
    expect(
      listVariables('store-1', { ...DEFAULT_LIST_STATE, showDeleted: true })
        .filter
    ).toEqual({});
  });

  it('sends the sort and page the user chose', () => {
    const variables = listVariables('store-1', {
      ...DEFAULT_LIST_STATE,
      sort: { key: 'code', desc: true },
      offset: 100,
      first: 20,
    });
    expect(variables.sort).toEqual({ key: 'code', desc: true });
    expect(variables.page).toEqual({ first: 20, offset: 100 });
  });

  it('reads an unknown Show value from the URL as all', () => {
    expect(roleFilterOf('customer')).toBe('customer');
    expect(roleFilterOf('patient')).toBe('all');
    expect(roleFilterOf(undefined)).toBe('all');
  });

  it('lists roles in a fixed order and marks stores, holds and deletions', () => {
    expect(rolesOf(acme)).toEqual(['customer', 'supplier']);
    expect(marksOf(acme)).toEqual([]);
    expect(
      marksOf({ isStore: true, onHold: true, deletedDatetime: '2026-01-01' })
    ).toEqual(['store', 'on-hold', 'deleted']);
  });
});

describe('adding a name', () => {
  it('ticks the role the list was filtered to', () => {
    expect(newNameDraft('new', 'supplier').roles).toEqual(['supplier']);
    expect(newNameDraft('new', 'all').roles).toEqual([]);
  });

  it('needs a name and a code that are not blank', () => {
    const draft = newNameDraft('new', 'all');
    expect(canSaveNewName(draft)).toBe(false);
    expect(canSaveNewName({ ...draft, name: 'Acme', code: '  ' })).toBe(false);
    expect(canSaveNewName({ ...draft, name: 'Acme', code: 'AC' })).toBe(true);
  });

  it('keeps the roles in order however they are ticked', () => {
    expect(withRole(['supplier'], 'customer', true)).toEqual([
      'customer',
      'supplier',
    ]);
    expect(withRole(['customer', 'supplier'], 'customer', false)).toEqual([
      'supplier',
    ]);
  });

  it('sends a facility with the trimmed name and code and its roles', () => {
    expect(
      insertInput({
        id: 'new',
        name: ' Acme ',
        code: ' AC ',
        roles: ['supplier', 'donor'],
      })
    ).toEqual({
      id: 'new',
      name: 'Acme',
      code: 'AC',
      type: 'FACILITY',
      isCustomer: false,
      isSupplier: true,
      isManufacturer: false,
      isDonor: true,
      onHold: false,
    });
  });

  it('puts a taken code beside Code, and an added-twice in the banner', () => {
    const insertError = (
      __typename: 'UniqueValueViolation' | 'RecordAlreadyExist'
    ): GraphqlResult<InsertCentralNameResult> => ({
      kind: 'success',
      data: {
        centralServer: {
          name: {
            insertName: {
              __typename: 'InsertCentralNameError',
              error: { __typename, description: '' },
            },
          },
        },
      },
    });
    expect(insertNameOutcome(insertError('UniqueValueViolation'))).toEqual({
      kind: 'rejected',
      field: 'code',
      messageKey: 'configure.customers-suppliers.error.code-taken',
    });
    expect(insertNameOutcome(insertError('RecordAlreadyExist'))).toMatchObject({
      kind: 'rejected',
      field: 'form',
    });
  });
});

describe('the Details card', () => {
  it('sends nothing but the id when nothing changed', () => {
    const input = detailsUpdate(acme, detailsDraft(acme));
    expect(input).toEqual({ id: 'name-1' });
    expect(changesSomething(input)).toBe(false);
  });

  it('sends only the fields changed', () => {
    expect(
      detailsUpdate(acme, {
        ...detailsDraft(acme),
        name: ' Acme Medical Ltd ',
        roles: ['supplier', 'manufacturer'],
        onHold: true,
      })
    ).toEqual({
      id: 'name-1',
      name: 'Acme Medical Ltd',
      isCustomer: false,
      isManufacturer: true,
      onHold: true,
    });
  });

  it('clears a comment by sending it as null', () => {
    expect(
      detailsUpdate(acme, { ...detailsDraft(acme), comment: '  ' })
    ).toEqual({ id: 'name-1', comment: { value: null } });
  });

  it("never sends a store's code, name or type, which change with the store", () => {
    expect(
      detailsUpdate(storeName, {
        ...detailsDraft(storeName),
        name: 'Renamed',
        code: 'NEW',
        type: 'FACILITY',
        onHold: true,
      })
    ).toEqual({ id: 'name-store', onHold: true });
  });

  it("can be saved with a blank name only on a store's name", () => {
    expect(canSaveDetails(acme, { ...detailsDraft(acme), name: '' })).toBe(
      false
    );
    expect(
      canSaveDetails(storeName, { ...detailsDraft(storeName), name: '' })
    ).toBe(true);
  });
});

describe('the Contact & location card', () => {
  it('sends changed lines, clearing a blanked one', () => {
    expect(
      contactUpdate(acme, {
        ...contactDraft(acme),
        address1: '',
        country: ' Fiji ',
        email: 'orders@acme.test',
      })
    ).toEqual({
      id: 'name-1',
      address1: { value: null },
      country: { value: 'Fiji' },
      email: { value: 'orders@acme.test' },
    });
  });

  it('sends nothing for an unset field left blank', () => {
    expect(contactUpdate(acme, contactDraft(acme))).toEqual({ id: 'name-1' });
  });
});

describe('the Identifiers & terms card', () => {
  it('sends a currency picked, numbers changed and a cleared margin', () => {
    expect(
      termsUpdate(acme, {
        ...termsDraft(acme),
        currencyId: 'cur-usd',
        margin: undefined,
        freightFactor: 1.2,
        hshCode: 'HSH-1',
      })
    ).toEqual({
      id: 'name-1',
      currencyId: { value: 'cur-usd' },
      margin: { value: null },
      freightFactor: { value: 1.2 },
      hshCode: { value: 'HSH-1' },
    });
  });

  it('clears the currency', () => {
    const withCurrency = { ...acme, currencyId: 'cur-usd' };
    expect(
      termsUpdate(withCurrency, { ...termsDraft(withCurrency), currencyId: '' })
    ).toEqual({ id: 'name-1', currencyId: { value: null } });
  });
});

describe("a card's save", () => {
  it('is saved when the name comes back', () => {
    expect(
      updateNameOutcome(
        updateResult({ __typename: 'CentralNameNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts each field rule beside its field', () => {
    expect(updateError('CentralNameNameRequired')).toMatchObject({
      field: 'name',
    });
    expect(updateError('CentralNameCodeRequired')).toMatchObject({
      field: 'code',
    });
    expect(updateError('UniqueValueViolation')).toMatchObject({
      field: 'code',
    });
    expect(updateError('CentralNameStoreType')).toMatchObject({
      field: 'type',
    });
    expect(updateError('CentralNameCurrencyNotFound')).toMatchObject({
      field: 'currencyId',
    });
    expect(updateError('CentralNameFreightFactorBelowMinimum')).toMatchObject({
      field: 'freightFactor',
      messageKey: 'configure.customers-suppliers.error.freight-factor-minimum',
    });
  });

  it('puts a rule about the whole name in the banner', () => {
    for (const typename of [
      'RecordNotFound',
      'CentralNameProtected',
      'CentralNameIsStore',
      'CentralNameInvalidCustomData',
      'CentralNameSupplyingStoreNotFound',
    ] as const)
      expect(updateError(typename)).toMatchObject({
        kind: 'rejected',
        field: 'form',
      });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(updateNameOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});

describe('which stores see the name', () => {
  const stores: StoreOption[] = [
    { id: 's2', code: 'NTH', name: 'North clinic', isDisabled: false },
    { id: 's1', code: 'CEN', name: 'Central warehouse', isDisabled: false },
  ];

  it('ticks and unticks a store without duplicating it', () => {
    expect(withStore(['s1'], 's2', true)).toEqual(['s1', 's2']);
    expect(withStore(['s1'], 's1', true)).toEqual(['s1']);
    expect(withStore(['s1', 's2'], 's1', false)).toEqual(['s2']);
  });

  it('lists stores matching code or name, in code order', () => {
    expect(storesMatching(stores, '').map(s => s.id)).toEqual(['s1', 's2']);
    expect(storesMatching(stores, 'clinic').map(s => s.id)).toEqual(['s2']);
    expect(storesMatching(stores, 'cen').map(s => s.id)).toEqual(['s1']);
  });

  it('sends the whole list of stores in one call', () => {
    expect(visibilityInput('name-1', ['s2', 's1'])).toEqual({
      nameId: 'name-1',
      storeIds: ['s1', 's2'],
    });
  });

  it('shows a refusal in the banner', () => {
    const refused: GraphqlResult<SetCentralNameVisibilityResult> = {
      kind: 'success',
      data: {
        centralServer: {
          name: {
            setNameVisibility: {
              __typename: 'CentralNameStoreJoinError',
              error: { __typename: 'CentralNameDeleted', description: '' },
            },
          },
        },
      },
    };
    expect(visibilityOutcome(refused)).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.customers-suppliers.error.deleted',
    });
  });
});

describe('deleting a name', () => {
  const deleteResult = (
    deleteName: DeleteCentralNameResult['centralServer']['name']['deleteName']
  ): GraphqlResult<DeleteCentralNameResult> => ({
    kind: 'success',
    data: { centralServer: { name: { deleteName } } },
  });

  it('is deleted when the server says so', () => {
    expect(
      deleteNameOutcome(deleteResult({ __typename: 'DeleteResponse', id: 'x' }))
    ).toEqual({ kind: 'deleted' });
  });

  it('shows what uses a name in use, in the server’s words', () => {
    expect(
      deleteNameOutcome(
        deleteResult({
          __typename: 'DeleteCentralNameError',
          error: {
            __typename: 'CentralNameInUse',
            description: 'Invoices refer to it',
          },
        })
      )
    ).toEqual({ kind: 'in-use', description: 'Invoices refer to it' });
  });

  it('refuses a system name with its own message', () => {
    expect(
      deleteNameOutcome(
        deleteResult({
          __typename: 'DeleteCentralNameError',
          error: { __typename: 'CentralNameProtected', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      messageKey: 'configure.customers-suppliers.error.protected',
    });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(deleteNameOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});
