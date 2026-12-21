import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  DeleteCentralUserResult,
  GrantCentralUserStoreAccessResult,
  InsertCentralUserResult,
  RevokeCentralUserStoreAccessResult,
  SetCentralUserPasswordResult,
  SetCentralUserStorePermissionsResult,
  UpdateCentralUserResult,
} from './users.generated';
import {
  activeInput,
  canSaveDetails,
  canSaveNewUser,
  canSavePassword,
  deleteUserOutcome,
  detailsChanged,
  detailsDraftFrom,
  grantStoreOutcome,
  insertInput,
  insertUserOutcome,
  newUserDraft,
  passwordsDiffer,
  permissionsOutcome,
  revokeStoreOutcome,
  setPasswordOutcome,
  sortedStores,
  storesToGive,
  updateDetailsInput,
  updateUserOutcome,
  userDisplayName,
  type User,
} from './userEditor';

const store = (
  storeId: string,
  name: string,
  isDefault = false
): User['stores'][number] => ({
  storeId,
  code: storeId.toUpperCase(),
  name,
  isDefault,
  permissions: [],
});

const mere: User = {
  id: 'user-1',
  username: 'mere',
  email: 'mere@example.org',
  language: 'ENGLISH',
  firstName: 'Mere',
  lastName: 'Tane',
  phoneNumber: null,
  jobTitle: 'Pharmacist',
  isActive: true,
  isProtected: false,
  stores: [store('clinic', 'Clinic'), store('central', 'Central', true)],
};

type SaveError = { __typename: 'SaveCentralUserError' } & {
  error: {
    __typename: Extract<
      InsertCentralUserResult['centralServer']['user']['insertUser'],
      { error: unknown }
    >['error']['__typename'];
    description: string;
  };
};
const saveError = (
  __typename: SaveError['error']['__typename']
): SaveError => ({
  __typename: 'SaveCentralUserError',
  error: { __typename, description: 'server says' },
});

const insertResult = (
  insertUser: InsertCentralUserResult['centralServer']['user']['insertUser']
): GraphqlResult<InsertCentralUserResult> => ({
  kind: 'success',
  data: { centralServer: { user: { insertUser } } },
});
const updateResult = (
  updateUser: UpdateCentralUserResult['centralServer']['user']['updateUser']
): GraphqlResult<UpdateCentralUserResult> => ({
  kind: 'success',
  data: { centralServer: { user: { updateUser } } },
});

describe('naming a user', () => {
  it('reads first and last name, or the username without one', () => {
    expect(userDisplayName(mere)).toBe('Mere Tane');
    expect(
      userDisplayName({ username: 'mere', firstName: ' ', lastName: null })
    ).toBe('mere');
    expect(
      userDisplayName({ username: 'mere', firstName: null, lastName: 'Tane' })
    ).toBe('Tane');
  });

  it('lists their default store first, then by name', () => {
    expect(sortedStores(mere.stores).map(s => s.storeId)).toEqual([
      'central',
      'clinic',
    ]);
  });
});

describe('a password typed twice', () => {
  it('can be saved only when both boxes match and are not empty', () => {
    expect(canSavePassword({ password: '', confirmPassword: '' })).toBe(false);
    expect(canSavePassword({ password: 'a', confirmPassword: 'b' })).toBe(
      false
    );
    expect(canSavePassword({ password: 'pass', confirmPassword: 'pass' })).toBe(
      true
    );
  });

  it('says they differ only once the second box has something in it', () => {
    expect(passwordsDiffer({ password: 'pass', confirmPassword: '' })).toBe(
      false
    );
    expect(passwordsDiffer({ password: 'pass', confirmPassword: 'pa' })).toBe(
      true
    );
    expect(passwordsDiffer({ password: 'pass', confirmPassword: 'pass' })).toBe(
      false
    );
  });
});

describe('adding a user', () => {
  const filled = {
    ...newUserDraft('new'),
    username: 'aroha',
    password: 'secret',
    confirmPassword: 'secret',
  };

  it('needs a username and the password typed the same twice', () => {
    expect(canSaveNewUser(newUserDraft('new'))).toBe(false);
    expect(canSaveNewUser({ ...filled, username: '  ' })).toBe(false);
    expect(canSaveNewUser({ ...filled, confirmPassword: 'secreT' })).toBe(
      false
    );
    expect(canSaveNewUser(filled)).toBe(true);
  });

  it('sends the username and password as typed, and no blank names', () => {
    expect(
      insertInput({
        ...filled,
        username: ' aroha',
        password: ' secret ',
        firstName: ' Aroha ',
        lastName: '',
        email: '  ',
      })
    ).toEqual({
      id: 'new',
      username: ' aroha',
      password: ' secret ',
      firstName: 'Aroha',
      lastName: null,
      email: null,
      language: 'ENGLISH',
    });
  });
});

describe('changing the details', () => {
  it('sends only what changed', () => {
    const draft = detailsDraftFrom(mere);
    expect(updateDetailsInput(mere, draft)).toEqual({ id: 'user-1' });
    expect(detailsChanged(mere, draft)).toBe(false);
    expect(
      updateDetailsInput(mere, {
        ...draft,
        username: 'mere.t',
        jobTitle: 'Chief pharmacist',
        language: 'TETUM',
      })
    ).toEqual({
      id: 'user-1',
      username: 'mere.t',
      jobTitle: { value: 'Chief pharmacist' },
      language: 'TETUM',
    });
  });

  it('clears an emptied text and sets one that was empty', () => {
    const draft = detailsDraftFrom(mere);
    expect(
      updateDetailsInput(mere, { ...draft, email: ' ', phoneNumber: '021 555' })
    ).toEqual({
      id: 'user-1',
      email: { value: null },
      phoneNumber: { value: '021 555' },
    });
  });

  it('needs a username', () => {
    expect(canSaveDetails({ ...detailsDraftFrom(mere), username: ' ' })).toBe(
      false
    );
  });

  it('deactivates or reactivates with the active flag alone', () => {
    expect(activeInput(mere, false)).toEqual({ id: 'user-1', isActive: false });
  });
});

describe('what a user save comes back as', () => {
  it('is saved when the user comes back', () => {
    expect(
      insertUserOutcome(
        insertResult({ __typename: 'CentralUserNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts a username rule beside the username', () => {
    for (const typename of [
      'CentralUsernameRequired',
      'CentralUsernamePadded',
      'UniqueValueViolation',
    ] as const)
      expect(
        insertUserOutcome(insertResult(saveError(typename)))
      ).toMatchObject({ kind: 'rejected', field: 'username' });
  });

  it('puts a missing password beside the password', () => {
    expect(
      insertUserOutcome(insertResult(saveError('CentralUserPasswordRequired')))
    ).toEqual({
      kind: 'rejected',
      field: 'password',
      messageKey: 'configure.users.error.password-required',
    });
  });

  it('says plainly why a protected user or yourself cannot be changed', () => {
    expect(
      updateUserOutcome(updateResult(saveError('CentralUserProtected')))
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.users.error.protected',
    });
    expect(
      updateUserOutcome(updateResult(saveError('CentralUserLocksOutSelf')))
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.users.error.locks-out-self-deactivate',
    });
  });

  it('tells deleting yourself apart from deactivating yourself', () => {
    const result: GraphqlResult<DeleteCentralUserResult> = {
      kind: 'success',
      data: {
        centralServer: {
          user: { deleteUser: saveError('CentralUserLocksOutSelf') },
        },
      },
    };
    expect(deleteUserOutcome(result)).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.users.error.locks-out-self-delete',
    });
    expect(
      deleteUserOutcome({
        kind: 'success',
        data: {
          centralServer: {
            user: { deleteUser: { __typename: 'DeleteResponse', id: 'x' } },
          },
        },
      })
    ).toEqual({ kind: 'saved' });
  });

  it('shows a password rule from a reset beside the password', () => {
    const result: GraphqlResult<SetCentralUserPasswordResult> = {
      kind: 'success',
      data: {
        centralServer: {
          user: { setUserPassword: saveError('CentralUserPasswordRequired') },
        },
      },
    };
    expect(setPasswordOutcome(result)).toMatchObject({ field: 'password' });
  });

  it('falls back to the server’s words for a rule it does not know', () => {
    expect(
      insertUserOutcome(
        insertResult({
          __typename: 'SaveCentralUserError',
          error: {
            // A newer server's rule.
            __typename: 'SomethingNew' as 'RecordNotFound',
            description: 'server says',
          },
        })
      )
    ).toEqual({ kind: 'rejected-unknown', description: 'server says' });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(insertUserOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});

describe('stores', () => {
  const storeError = <T extends string>(__typename: T) => ({
    __typename: 'CentralUserStoreAccessError' as const,
    error: { __typename, description: '' },
  });

  it('offers only enabled stores the user does not have, by name', () => {
    const all = [
      { id: 'clinic', name: 'Clinic', isDisabled: false },
      { id: 'zeta', name: 'Zeta', isDisabled: false },
      { id: 'old', name: 'Old', isDisabled: true },
      { id: 'alpha', name: 'Alpha', isDisabled: false },
    ];
    expect(storesToGive(all, mere).map(s => s.id)).toEqual(['alpha', 'zeta']);
  });

  it('puts a rule about the store given beside the store picker', () => {
    const result: GraphqlResult<GrantCentralUserStoreAccessResult> = {
      kind: 'success',
      data: {
        centralServer: {
          user: {
            grantUserStoreAccess: storeError('CentralStoreOnAnotherSite'),
          },
        },
      },
    };
    expect(grantStoreOutcome(result)).toEqual({
      kind: 'rejected',
      field: 'store',
      messageKey: 'configure.users.error.store-on-another-site',
    });
  });

  it('puts a rule from removing a store in the card’s banner', () => {
    const result = (
      typename: 'CentralUserProtected' | 'CentralUserLocksOutSelf'
    ): GraphqlResult<RevokeCentralUserStoreAccessResult> => ({
      kind: 'success',
      data: {
        centralServer: {
          user: { revokeUserStoreAccess: storeError(typename) },
        },
      },
    });
    expect(revokeStoreOutcome(result('CentralUserProtected'))).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.users.error.protected-stores',
    });
    expect(revokeStoreOutcome(result('CentralUserLocksOutSelf'))).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.users.error.locks-out-self-stores',
    });
  });
});

describe('permissions', () => {
  const result = (
    __typename: 'CentralUserLocksOutSelf' | 'CentralUserProtected'
  ): GraphqlResult<SetCentralUserStorePermissionsResult> => ({
    kind: 'success',
    data: {
      centralServer: {
        user: {
          setUserStorePermissions: {
            __typename: 'SetCentralUserStorePermissionsError',
            error: { __typename, description: '' },
          },
        },
      },
    },
  });

  it('says plainly why permissions could not be taken away', () => {
    expect(permissionsOutcome(result('CentralUserLocksOutSelf'))).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.users.error.locks-out-self-permissions',
    });
    expect(permissionsOutcome(result('CentralUserProtected'))).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.users.error.protected-permissions',
    });
  });
});
