// Health Supply Hub connection form logic (spec/procurement/hsh/rules.md
// § Connecting to HSH), pure for the unit tests: the seed from the saved
// connection (the password always starts blank, and is entered for every save
// and test, as the Synchronisation section's is), the required-field rules
// Save and Test connection check on click, the input sent, and the message
// each refusal shows.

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
  password: string;
  /** HSH's web app, where a tender's link opens; blank when it is at `url`. */
  webUrl: string;
};

export const initialHshForm = (saved: HshSettings | null): HshFormState => ({
  isEnabled: saved?.isEnabled ?? false,
  url: saved?.url ?? '',
  username: saved?.username ?? '',
  password: '',
  webUrl: saved?.webUrl ?? '',
});

/*
 * The fields each button needs. The password is needed for every save and
 * test (OMS-REG-PRCM-HSH-01.12, -02.9); the address and user name for a save
 * with the connection turned on (OMS-REG-PRCM-HSH-01.3) and for every test.
 */
export const hshFieldErrors = (
  form: HshFormState,
  needsAddress: boolean
): FieldError[] => [
  {
    id: 'url',
    label: t('label.hsh-url'),
    failed: needsAddress && form.url.trim() === '',
  },
  {
    id: 'username',
    label: t('label.hsh-username'),
    failed: needsAddress && form.username.trim() === '',
  },
  {
    id: 'password',
    label: t('label.hsh-password'),
    failed: form.password === '',
  },
];

export const buildHshInput = (
  form: HshFormState
): UpdateHshSettingsVariables['input'] => ({
  isEnabled: form.isEnabled,
  url: form.url.trim(),
  username: form.username.trim(),
  password: form.password,
  webUrl: form.webUrl.trim(),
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
  HshInvalidWebUrl: 'error.hsh-invalid-web-url',
  HshMissingDetails: 'error.hsh-missing-details',
  HshCannotReach: 'error.hsh-cannot-reach',
  HshUnexpectedResponse: 'error.hsh-unexpected-response',
  HshInvalidCredentials: 'error.hsh-invalid-credentials',
  HshUserHasNoOrganisation: 'error.hsh-no-organisation',
  HshRejected: 'error.hsh-rejected',
};

export const hshErrorKey = (error: UpdateError | TestError): LocaleKey =>
  ERROR_KEYS[error.__typename];

// When the request doesn't reach this server, so there's no reason to give
export const HSH_SAVE_FAILED: LocaleKey = 'error.unable-to-save-settings';
export const HSH_TEST_FAILED: LocaleKey = 'error.connection-error';
