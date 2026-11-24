import { createEffect, createResource, createSignal, Show } from 'solid-js';
import { graphqlFetch } from '../../../api/graphql';
import { gated } from '../../../api/gated';
import { TextField } from '../../../ui/elements/inputs/TextField';
import { PasswordField } from '../../../ui/elements/inputs/PasswordField';
import { ToggleSwitch } from '../../../ui/elements/inputs/ToggleSwitch';
import { Button } from '../../../ui/elements/buttons/Button';
import { Alert } from '../../../ui/elements/feedback/Alert';
import { ErrorDetails } from '../../../ui/elements/feedback/ErrorDetails';
import { Spinner } from '../../../ui/elements/feedback/Spinner';
import { SaveIcon } from '../../../ui/icons';
import { Stack } from '../../../ui/layout/Stack/Stack';
import { HStack } from '../../../ui/layout/Stack/HStack';
import { createFormValidation } from '../../../ui/layout/Form/formValidation';
import { t } from '../../../intl';
import {
  buildHshInput,
  HSH_SAVE_FAILED,
  HSH_TEST_FAILED,
  hshErrorKey,
  hshFieldErrors,
  initialHshForm,
  savedHshSettings,
  type HshFormState,
} from './hshForm';
import {
  HshSettings,
  TestHshConnection,
  UpdateHshSettings,
} from './hshSettings.generated';

type Outcome =
  | { severity: 'success'; message: string }
  | { severity: 'error'; message: string; detail?: string };

/*
 * Health Supply Hub connection (spec/procurement/hsh/ui-surface.md § Set-up)
 * — central server + Server Admin only (gated by the page; the server
 * enforces both). Save stores the details without signing in to HSH; Test
 * connection signs in with what the form holds, saved or not, and saves
 * nothing. The password always starts blank and is entered for every save and
 * test, as in the Synchronisation section (OMS-REG-PRCM-HSH-01.12). Nothing
 * can be edited, saved or tested until the saved connection has loaded: a
 * blank form saved over it would turn the connection off. A save or test
 * shows its one outcome under the fields; there is no separate status line.
 */
export const HshSection = () => {
  // Non-suspending read — this section lives inside an already-open page
  // (kdd/solid-reactivity-pitfalls § no remounts). Undefined until it has
  // loaded, and for good if the read failed (savedHshSettings).
  const [savedData, { mutate }] = createResource(async () =>
    savedHshSettings(await graphqlFetch(HshSettings, {}))
  );
  const saved = () => gated(savedData);

  const [form, setForm] = createSignal<HshFormState>(initialHshForm(null));
  const [busy, setBusy] = createSignal<'save' | 'test'>();
  const [outcome, setOutcome] = createSignal<Outcome>();

  // Seed from the saved connection once it arrives, unless the user has
  // started editing.
  let touched = false;
  createEffect(() => {
    const settings = saved();
    if (settings && !touched) setForm(initialHshForm(settings));
  });

  // Save needs the address and user name only when the connection is on;
  // Test always does. Both need the password.
  const [checkingAll, setCheckingAll] = createSignal(false);
  const validation = createFormValidation(() =>
    hshFieldErrors(form(), form().isEnabled || checkingAll())
  );

  const edit = (patch: Partial<HshFormState>) => {
    touched = true;
    setOutcome(undefined);
    setForm({ ...form(), ...patch });
  };

  const failed = (kind: string, message: string): Outcome | undefined =>
    kind === 'unauthenticated' ? undefined : { severity: 'error', message };

  const save = async () => {
    if (busy() || !saved()) return;
    setCheckingAll(false);
    validation.arm();
    if (!validation.valid()) return;
    setBusy('save');
    setOutcome(undefined);
    const result = await graphqlFetch(
      UpdateHshSettings,
      { input: buildHshInput(form()) },
      { background: true }
    );
    if (result.kind === 'success') {
      const response = result.data.centralServer.hsh.updateSettings;
      if (response.__typename === 'HshSettingsNode') {
        mutate(response);
        touched = false;
        validation.reset();
        setForm(initialHshForm(response));
        setOutcome({
          severity: 'success',
          message: t('success.hsh-settings-saved'),
        });
      } else {
        setOutcome({
          severity: 'error',
          message: t(hshErrorKey(response.error)),
        });
      }
    } else {
      setOutcome(failed(result.kind, t(HSH_SAVE_FAILED)));
    }
    setBusy(undefined);
  };

  const testConnection = async () => {
    if (busy() || !saved()) return;
    setCheckingAll(true);
    validation.arm();
    if (!validation.valid()) return;
    setBusy('test');
    setOutcome(undefined);
    const result = await graphqlFetch(
      TestHshConnection,
      { input: buildHshInput(form()) },
      { background: true }
    );
    if (result.kind === 'success') {
      const response = result.data.centralServer.hsh.testConnection;
      if (response.__typename === 'HshConnectionTestNode') {
        setOutcome({
          severity: 'success',
          message: t('success.hsh-connection', {
            username: response.username,
            organisation: response.organisationName,
          }),
        });
      } else {
        setOutcome({
          severity: 'error',
          message: t(hshErrorKey(response.error)),
          detail: response.error.description,
        });
      }
    } else {
      setOutcome(failed(result.kind, t(HSH_TEST_FAILED)));
    }
    setBusy(undefined);
  };

  return (
    <form
      aria-label={t('heading.health-supply-hub')}
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
    >
      <Show
        when={saved()}
        fallback={<Spinner center data-testid="hsh-settings-loading" />}
      >
        {/* No connection status above the fields: the switch already says
            whether tenders use HSH, and a green "Connected" there doubled
            the success a Save shows under the fields. */}
        <Stack>
          <ToggleSwitch
            label={t('label.hsh-use')}
            checked={form().isEnabled}
            onChange={isEnabled => edit({ isEnabled })}
            disabled={busy() !== undefined}
            testId="hsh-settings-enabled"
          />
          <TextField
            label={t('label.hsh-url')}
            value={form().url}
            placeholder="https://"
            error={validation.errorFor('url')}
            onInput={e => edit({ url: e.currentTarget.value })}
            disabled={busy() !== undefined}
            data-testid="hsh-settings-url"
          />
          <TextField
            label={t('label.hsh-username')}
            value={form().username}
            error={validation.errorFor('username')}
            onInput={e => edit({ username: e.currentTarget.value })}
            disabled={busy() !== undefined}
            data-testid="hsh-settings-username"
          />
          <PasswordField
            label={t('label.hsh-password')}
            // Not "off", which Chrome ignores on a form with a user name and
            // password, filling in the signed-in admin's own login
            autocomplete="new-password"
            value={form().password}
            error={validation.errorFor('password')}
            onInput={e => edit({ password: e.currentTarget.value })}
            disabled={busy() !== undefined}
            data-testid="hsh-settings-password"
          />
          {/* Optional, and last: only a development HSH runs its web app
              at another address than its API. */}
          <TextField
            label={t('label.hsh-web-url')}
            helperText={t('description.hsh-web-url')}
            value={form().webUrl}
            placeholder="https://"
            onInput={e => edit({ webUrl: e.currentTarget.value })}
            disabled={busy() !== undefined}
            data-testid="hsh-settings-web-url"
          />
          <Show when={outcome()}>
            {current => (
              <Alert
                severity={current().severity}
                testId="hsh-settings-outcome"
              >
                <div>{current().message}</div>
                <Show
                  when={(() => {
                    const value = current();
                    return value.severity === 'error'
                      ? value.detail
                      : undefined;
                  })()}
                >
                  {detail => <ErrorDetails detail={detail()} />}
                </Show>
              </Alert>
            )}
          </Show>
          <HStack justify="end" gap="md">
            <Button
              variant="secondary"
              loading={busy() === 'test'}
              disabled={busy() === 'save'}
              onClick={() => void testConnection()}
              data-testid="hsh-settings-test"
            >
              {t('button.test-connection')}
            </Button>
            <Button
              type="submit"
              icon={<SaveIcon />}
              loading={busy() === 'save'}
              disabled={busy() === 'test'}
              data-testid="hsh-settings-save"
            >
              {t('button.save')}
            </Button>
          </HStack>
        </Stack>
      </Show>
    </form>
  );
};
