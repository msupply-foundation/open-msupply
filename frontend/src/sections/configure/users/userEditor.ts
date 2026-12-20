import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralUserDetailFragment,
  DeleteCentralUserResult,
  GrantCentralUserStoreAccessResult,
  InsertCentralUserResult,
  InsertCentralUserVariables,
  RevokeCentralUserStoreAccessResult,
  SetCentralUserDefaultStoreResult,
  SetCentralUserPasswordResult,
  SetCentralUserStorePermissionsResult,
  UpdateCentralUserResult,
  UpdateCentralUserVariables,
} from './users.generated';

/*
 * Configure › Access › Users — the editors' logic, pure so it is pinned by
 * tests (userEditor.test.ts): the drafts, what each save sends, and where each
 * rule the server can name shows its message (units/unitEditor.ts's pattern).
 */

export type User = CentralUserDetailFragment;
export type UserStore = User['stores'][number];
export type Language = User['language'];

/** The languages a user's profile can name, each in its own language (as the
 *  app's language picker names them), so they need no translation. */
export const LANGUAGES: { value: Language; label: string }[] = [
  { value: 'ENGLISH', label: 'English' },
  { value: 'FRENCH', label: 'Français' },
  { value: 'SPANISH', label: 'Español' },
  { value: 'PORTUGUESE', label: 'Português' },
  { value: 'RUSSIAN', label: 'Русский' },
  { value: 'LAOS', label: 'ລາວ' },
  { value: 'KHMER', label: 'ខ្មែរ' },
  { value: 'TETUM', label: 'Tetun' },
];

export const languageLabel = (language: Language): string =>
  LANGUAGES.find(option => option.value === language)?.label ?? language;

/** The user's name as people read it, or their username when they have none. */
export const userDisplayName = (user: {
  username: string;
  firstName: string | null;
  lastName: string | null;
}): string =>
  [user.firstName, user.lastName]
    .map(part => part?.trim() ?? '')
    .filter(Boolean)
    .join(' ') || user.username;

/** The stores in the order the page shows them: the default first, then by
 *  name. */
export const sortedStores = <S extends { isDefault: boolean; name: string }>(
  stores: readonly S[]
): S[] =>
  [...stores].sort(
    (a, b) =>
      Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name)
  );

// ── Passwords ──────────────────────────────────────────────────────────────

/** A password typed twice: the second must match before it can be saved. */
export interface PasswordPair {
  password: string;
  confirmPassword: string;
}

/** Whether the second box disagrees with the first — shown once both have
 *  something in them, so the user is not told off mid-word. */
export const passwordsDiffer = (pair: PasswordPair): boolean =>
  pair.confirmPassword.length > 0 && pair.password !== pair.confirmPassword;

export const canSavePassword = (pair: PasswordPair): boolean =>
  pair.password.length > 0 && pair.password === pair.confirmPassword;

// ── Adding a user ──────────────────────────────────────────────────────────

export type NewUserDraft = PasswordPair & {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  language: Language;
};

export const newUserDraft = (id: string): NewUserDraft => ({
  id,
  username: '',
  firstName: '',
  lastName: '',
  email: '',
  password: '',
  confirmPassword: '',
  language: 'ENGLISH',
});

/** Save is offered once there is a username and the password is typed the
 *  same twice. The server checks the username too, and its answer shows
 *  beside the field. */
export const canSaveNewUser = (draft: NewUserDraft): boolean =>
  draft.username.trim().length > 0 && canSavePassword(draft);

/** A blank text is no value. */
const optional = (value: string): string | null =>
  value.trim() ? value.trim() : null;

/** The username goes as typed: a space around it is the server's rule
 *  (CentralUsernamePadded), shown beside the field, not quietly trimmed.
 *  The password goes as typed too: a space in it is part of the secret. */
export const insertInput = (
  draft: NewUserDraft
): InsertCentralUserVariables['input'] => ({
  id: draft.id,
  username: draft.username,
  password: draft.password,
  firstName: optional(draft.firstName),
  lastName: optional(draft.lastName),
  email: optional(draft.email),
  language: draft.language,
});

// ── Changing the details ───────────────────────────────────────────────────

export interface DetailsDraft {
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  jobTitle: string;
  language: Language;
}

export const detailsDraftFrom = (user: User): DetailsDraft => ({
  username: user.username,
  firstName: user.firstName ?? '',
  lastName: user.lastName ?? '',
  email: user.email ?? '',
  phoneNumber: user.phoneNumber ?? '',
  jobTitle: user.jobTitle ?? '',
  language: user.language,
});

export const canSaveDetails = (draft: DetailsDraft): boolean =>
  draft.username.trim().length > 0;

type UpdateInput = UpdateCentralUserVariables['input'];
type NullableTextKey =
  'firstName' | 'lastName' | 'email' | 'phoneNumber' | 'jobTitle';
const NULLABLE_TEXT: NullableTextKey[] = [
  'firstName',
  'lastName',
  'email',
  'phoneNumber',
  'jobTitle',
];

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value. A text emptied is sent as `{ value: null }` (cleared). */
export const updateDetailsInput = (
  user: User,
  draft: DetailsDraft
): UpdateInput => {
  const input: UpdateInput = { id: user.id };
  if (draft.username !== user.username) input.username = draft.username;
  for (const key of NULLABLE_TEXT) {
    const value = optional(draft[key]);
    if (value !== (user[key] ?? null)) input[key] = { value };
  }
  if (draft.language !== user.language) input.language = draft.language;
  return input;
};

/** Whether the details draft would change anything. */
export const detailsChanged = (user: User, draft: DetailsDraft): boolean =>
  Object.keys(updateDetailsInput(user, draft)).length > 1;

/** Deactivate or reactivate: only the active flag. */
export const activeInput = (user: User, isActive: boolean): UpdateInput => ({
  id: user.id,
  isActive,
});

// ── Where each rule's message goes ─────────────────────────────────────────

/** The fields a user rule's message can go beside. */
export type UserField = 'username' | 'password';

type SaveUserTypename = ErrorTypename<
  InsertCentralUserResult['centralServer']['user']['insertUser']
>;

const SAVE_USER_RULES: Record<SaveUserTypename, ErrorRule<UserField>> = {
  CentralUsernameRequired: {
    field: 'username',
    messageKey: 'configure.users.error.username-required',
  },
  CentralUsernamePadded: {
    field: 'username',
    messageKey: 'configure.users.error.username-padded',
  },
  UniqueValueViolation: {
    field: 'username',
    messageKey: 'configure.users.error.username-taken',
  },
  CentralUserPasswordRequired: {
    field: 'password',
    messageKey: 'configure.users.error.password-required',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.users.error.already-exists',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.users.error.not-found',
  },
  CentralUserProtected: {
    field: 'form',
    messageKey: 'configure.users.error.protected',
  },
  CentralUserLocksOutSelf: {
    field: 'form',
    messageKey: 'configure.users.error.locks-out-self-deactivate',
  },
};

/** Deleting yourself is the lock-out a delete can hit. */
const DELETE_USER_RULES: Record<
  ErrorTypename<DeleteCentralUserResult['centralServer']['user']['deleteUser']>,
  ErrorRule<UserField>
> = {
  ...SAVE_USER_RULES,
  CentralUserLocksOutSelf: {
    field: 'form',
    messageKey: 'configure.users.error.locks-out-self-delete',
  },
};

export const insertUserOutcome = (
  result: GraphqlResult<InsertCentralUserResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.user.insertUser,
    SAVE_USER_RULES
  );

export const updateUserOutcome = (
  result: GraphqlResult<UpdateCentralUserResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.user.updateUser,
    SAVE_USER_RULES
  );

export const setPasswordOutcome = (
  result: GraphqlResult<SetCentralUserPasswordResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.user.setUserPassword,
    SAVE_USER_RULES
  );

export const deleteUserOutcome = (
  result: GraphqlResult<DeleteCentralUserResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.user.deleteUser,
    DELETE_USER_RULES
  );

// ── Stores ─────────────────────────────────────────────────────────────────

/** Giving a store: a rule about the store chosen goes beside the store
 *  picker; one about the user, in the card's banner. */
export type StoreField = 'store';

type StoreAccessTypename = ErrorTypename<
  GrantCentralUserStoreAccessResult['centralServer']['user']['grantUserStoreAccess']
>;

const GRANT_STORE_RULES: Record<StoreAccessTypename, ErrorRule<StoreField>> = {
  CentralStoreDoesNotExist: {
    field: 'store',
    messageKey: 'configure.users.error.store-does-not-exist',
  },
  CentralUserAlreadyHasStore: {
    field: 'store',
    messageKey: 'configure.users.error.already-has-store',
  },
  CentralStoreOnAnotherSite: {
    field: 'store',
    messageKey: 'configure.users.error.store-on-another-site',
  },
  CentralUserDoesNotHaveStore: {
    field: 'form',
    messageKey: 'configure.users.error.does-not-have-store',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.users.error.not-found',
  },
  CentralUserProtected: {
    field: 'form',
    messageKey: 'configure.users.error.protected-stores',
  },
  CentralUserLocksOutSelf: {
    field: 'form',
    messageKey: 'configure.users.error.locks-out-self-stores',
  },
};

/** Removing a store or making one the default: the row's own button, so every
 *  message goes in the card's banner. */
const CHANGE_STORE_RULES: Record<StoreAccessTypename, ErrorRule<never>> = {
  CentralStoreDoesNotExist: {
    field: 'form',
    messageKey: 'configure.users.error.store-does-not-exist',
  },
  CentralUserAlreadyHasStore: {
    field: 'form',
    messageKey: 'configure.users.error.already-has-store',
  },
  CentralStoreOnAnotherSite: {
    field: 'form',
    messageKey: 'configure.users.error.store-on-another-site',
  },
  CentralUserDoesNotHaveStore: {
    field: 'form',
    messageKey: 'configure.users.error.does-not-have-store',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.users.error.not-found',
  },
  CentralUserProtected: {
    field: 'form',
    messageKey: 'configure.users.error.protected-stores',
  },
  CentralUserLocksOutSelf: {
    field: 'form',
    messageKey: 'configure.users.error.locks-out-self-stores',
  },
};

export const grantStoreOutcome = (
  result: GraphqlResult<GrantCentralUserStoreAccessResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.user.grantUserStoreAccess,
    GRANT_STORE_RULES
  );

export const revokeStoreOutcome = (
  result: GraphqlResult<RevokeCentralUserStoreAccessResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.user.revokeUserStoreAccess,
    CHANGE_STORE_RULES
  );

export const defaultStoreOutcome = (
  result: GraphqlResult<SetCentralUserDefaultStoreResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.user.setUserDefaultStore,
    CHANGE_STORE_RULES
  );

/** The stores a user could be given: those they do not have yet, enabled
 *  ones only, by name. */
export const storesToGive = <
  S extends { id: string; name: string; isDisabled: boolean },
>(
  all: readonly S[],
  user: Pick<User, 'stores'>
): S[] => {
  const has = new Set(user.stores.map(store => store.storeId));
  return all
    .filter(store => !store.isDisabled && !has.has(store.id))
    .sort((a, b) => a.name.localeCompare(b.name));
};

// ── Permissions ────────────────────────────────────────────────────────────

type PermissionsTypename = ErrorTypename<
  SetCentralUserStorePermissionsResult['centralServer']['user']['setUserStorePermissions']
>;

const PERMISSIONS_RULES: Record<PermissionsTypename, ErrorRule<never>> = {
  CentralStoreDoesNotExist: {
    field: 'form',
    messageKey: 'configure.users.error.store-does-not-exist',
  },
  CentralStoreOnAnotherSite: {
    field: 'form',
    messageKey: 'configure.users.error.store-on-another-site',
  },
  CentralUserDoesNotHaveStore: {
    field: 'form',
    messageKey: 'configure.users.error.does-not-have-store',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.users.error.not-found',
  },
  CentralUserProtected: {
    field: 'form',
    messageKey: 'configure.users.error.protected-permissions',
  },
  CentralUserLocksOutSelf: {
    field: 'form',
    messageKey: 'configure.users.error.locks-out-self-permissions',
  },
};

export const permissionsOutcome = (
  result: GraphqlResult<SetCentralUserStorePermissionsResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.user.setUserStorePermissions,
    PERMISSIONS_RULES
  );
