// Health Supply Hub connection form logic (spec/procurement/hsh/rules.md
// § Connecting to HSH), pure for the unit tests: the seed from the saved
// connection (the password always starts blank; the live HSH's address unless
// a custom server is saved), the required-field rules Save and Test connection
// check on click, the input sent, the saved connection's line, and the message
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
 * connection off.
 */
export const savedHshSettings = (
  result: GraphqlResult<HshSettingsResult>
): HshSettings | undefined =>
  result.kind === 'success'
    ? result.data.centralServer.hsh.settings
    : undefined;

export type HshFormState = {
  isEnabled: boolean;
  /** On for a test or development HSH; off is the live HSH. */
  useCustomServer: boolean;
  /** The custom server's address, sent only while `useCustomServer` is on. */
  url: string;
  username: string;
  password: string;
};

/*
 * A saved address other than the live HSH's is a custom server, including one
 * saved before there was a default (OMS-REG-PRCM-HSH-01.16, -01.17).
 */
export const initialHshForm = (saved: HshSettings | null): HshFormState => {
  const useCustomServer = !!saved && saved.url !== saved.defaultUrl;
  return {
    isEnabled: saved?.isEnabled ?? false,
    useCustomServer,
    url: useCustomServer ? saved.url : '',
    username: saved?.username ?? '',
    password: '',
  };
};

/*
 * The fields each button needs. Test connection, and Save with the connection
 * turned on, sign in to HSH: they need the user name and password, and the
 * address when Use custom server is on (OMS-REG-PRCM-HSH-01.23, -02.9). Save
 * with it turned off needs nothing (OMS-REG-PRCM-HSH-01.20).
 */
export const hshFieldErrors = (
  form: HshFormState,
  action: 'save' | 'test'
): FieldError[] => {
  const signsIn = action === 'test' || form.isEnabled;
  return [
    {
      id: 'url',
      label: t('label.hsh-url'),
      failed: signsIn && form.useCustomServer && form.url.trim() === '',
    },
    {
      id: 'username',
      label: t('label.hsh-integration-username'),
      failed: signsIn && form.username.trim() === '',
    },
    {
      id: 'password',
      label: t('label.hsh-integration-password'),
      failed: signsIn && form.password === '',
    },
  ];
};

/*
 * A blank address is the live HSH's. Turned off, the password is left out, so
 * the server keeps the saved one (OMS-REG-PRCM-HSH-01.20).
 */
export const buildHshInput = (
  form: HshFormState
): UpdateHshSettingsVariables['input'] => ({
  isEnabled: form.isEnabled,
  url: form.useCustomServer ? form.url.trim() : '',
  username: form.username.trim(),
  password: form.isEnabled ? form.password : '',
});

/*
 * "Connected to <organisation> as <user>." for a connection saved turned on.
 * Nothing for one saved before the organisation was kept, until it's saved
 * again (OMS-REG-PRCM-HSH-01.19).
 */
export const hshConnectedText = (
  saved: HshSettings | undefined
): string | undefined =>
  saved?.isConnected && saved.organisationName
    ? t('messages.hsh-connected', {
        organisation: saved.organisationName,
        username: saved.username,
      })
    : undefined;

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
  HshUnexpectedResponse: 'error.hsh-unexpected-response',
  HshInvalidCredentials: 'error.hsh-invalid-credentials',
  HshUserHasNoOrganisation: 'error.hsh-no-organisation',
  HshNotIntegrationUser: 'error.hsh-not-integration-user',
  HshRejected: 'error.hsh-rejected',
};

export const hshErrorKey = (error: UpdateError | TestError): LocaleKey =>
  ERROR_KEYS[error.__typename];

// When the request doesn't reach this server, so there's no reason to give
export const HSH_SAVE_FAILED: LocaleKey = 'error.unable-to-save-settings';
export const HSH_TEST_FAILED: LocaleKey = 'error.connection-error';
