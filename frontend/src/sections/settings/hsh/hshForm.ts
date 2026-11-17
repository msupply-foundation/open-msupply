// Health Supply Hub connection form logic (spec/procurement/hsh/rules.md
// § Connecting to HSH), pure for the unit tests: the seed from the saved
// connection (the password always starts blank), the required-field rules
// Save and Test connection check on click, the input sent (a blank password
// keeps the saved one), and the message each refusal shows.

import type { GraphqlResult } from '../../../api/graphql';
import { t, type LocaleKey } from '../../../intl';
import type { FieldError } from '../../../ui/layout/Form/formValidation';
import type {
  HshSettingsResult,
  TestHshConnectionResult,
  UpdateHshSettingsResult,
  UpdateHshSettingsVariables,
} from './hshSettings.generated';

export type HshSettings = HshSettingsResult['centralServer']['hsh']['settings'];

/*
 * The saved connection the form edits, or undefined when the read failed.
 * graphqlFetch has already shown the failure in the global unexpected-error
 * (or permission-denied) dialog, so the section keeps its spinner rather than
 * showing a blank form: a blank form saved over the real one would turn the
 * connection off and drop the saved password.
 */
export const savedHshSettings = (
  result: GraphqlResult<HshSettingsResult>
): HshSettings | undefined =>
  result.kind === 'success'
    ? result.data.centralServer.hsh.settings
    : undefined;

export type HshFormState = {
  isEnabled: boolean;
  url: string;
  username: string;
  /** Blank keeps the saved password. */
  password: string;
};

export const initialHshForm = (saved: HshSettings | null): HshFormState => ({
  isEnabled: saved?.isEnabled ?? false,
  url: saved?.url ?? '',
  username: saved?.username ?? '',
  password: '',
});

// The address as the server saves it: trimmed, with no trailing slash.
const normaliseUrl = (url: string) => url.trim().replace(/\/+$/, '');

/*
 * Whether a blank password keeps the saved one: only while the address and
 * user name are the saved ones, as the server decides. Changing either needs
 * the password again, so the saved password is never sent to another address
 * or tried for another user (OMS-REG-PRCM-HSH-01.10, -02.8).
 */
export const keepsSavedPassword = (
  form: HshFormState,
  saved: HshSettings | null
): boolean =>
  !!saved?.hasPassword &&
  normaliseUrl(form.url) === saved.url &&
  form.username.trim() === saved.username;

/*
 * The note under the password field: blank keeps the saved password; or, once
 * the address or user name differs from the saved ones, that the password is
 * needed again. A neutral note shown while editing, ahead of the required
 * error Save and Test connection give (OMS-REG-PRCM-HSH-01.11).
 */
export const passwordHint = (
  form: HshFormState,
  saved: HshSettings | null
): LocaleKey | undefined => {
  if (!saved?.hasPassword) return undefined;
  return keepsSavedPassword(form, saved)
    ? 'label.hsh-password-saved'
    : 'label.hsh-password-needed-again';
};

/*
 * The details needed to sign in. Save checks them only when the connection is
 * turned on (OMS-REG-PRCM-HSH-01.3); Test connection always does. The
 * password is needed unless a blank one keeps the saved one.
 */
export const hshFieldErrors = (
  form: HshFormState,
  keepsPassword: boolean
): FieldError[] => [
  {
    id: 'url',
    label: t('label.hsh-url'),
    failed: form.url.trim() === '',
  },
  {
    id: 'username',
    label: t('label.hsh-username'),
    failed: form.username.trim() === '',
  },
  {
    id: 'password',
    label: t('label.hsh-password'),
    failed: form.password === '' && !keepsPassword,
  },
];

export const buildHshInput = (
  form: HshFormState
): UpdateHshSettingsVariables['input'] => ({
  isEnabled: form.isEnabled,
  url: form.url.trim(),
  username: form.username.trim(),
  // Left out, the server keeps the saved password (OMS-REG-PRCM-HSH-01.4)
  password: form.password === '' ? undefined : form.password,
});

type UpdateError = Extract<
  UpdateHshSettingsResult['centralServer']['hsh']['updateSettings'],
  { __typename: 'UpdateHshSettingsError' }
>['error'];

type TestError = Extract<
  TestHshConnectionResult['centralServer']['hsh']['testConnection'],
  { __typename: 'TestHshConnectionError' }
>['error'];

const ERROR_KEYS: Record<
  UpdateError['__typename'] | TestError['__typename'],
  LocaleKey
> = {
  HshInvalidUrl: 'error.hsh-invalid-url',
  HshMissingDetails: 'error.hsh-missing-details',
  HshCannotReach: 'error.hsh-cannot-reach',
  HshInvalidCredentials: 'error.hsh-invalid-credentials',
  HshUserHasNoOrganisation: 'error.hsh-no-organisation',
  HshRejected: 'error.hsh-rejected',
};

export const hshErrorKey = (error: UpdateError | TestError): LocaleKey =>
  ERROR_KEYS[error.__typename];

export const HSH_FALLBACK_ERROR: LocaleKey = 'error.unable-to-save-settings';
