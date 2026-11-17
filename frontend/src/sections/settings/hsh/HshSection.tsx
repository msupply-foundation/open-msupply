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
  HSH_FALLBACK_ERROR,
  hshErrorKey,
  hshFieldErrors,
  initialHshForm,
  keepsSavedPassword,
  passwordHint,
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
 * nothing. The password always starts blank: blank keeps the saved one
 * (OMS-REG-PRCM-HSH-01.4). Nothing can be edited, saved or tested until the
 * saved connection has loaded: a blank form saved over it would turn it off
 * and drop the saved password.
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

  const keepsPassword = () => keepsSavedPassword(form(), saved() ?? null);
  // Save needs the details only when the connection is on; Test always does.
  const [checkingAll, setCheckingAll] = createSignal(false);
  const validation = createFormValidation(() =>
    form().isEnabled || checkingAll()
      ? hshFieldErrors(form(), keepsPassword())
      : []
  );

  const edit = (patch: Partial<HshFormState>) => {
    touched = true;
    setOutcome(undefined);
    setForm({ ...form(), ...patch });
  };

  const failed = (kind: string): Outcome | undefined =>
    kind === 'unauthenticated'
      ? undefined
      : { severity: 'error', message: t(HSH_FALLBACK_ERROR) };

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
      setOutcome(failed(result.kind));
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
      setOutcome(failed(result.kind));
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
        {settings => (
          <Stack>
            <Alert
              severity={settings().isConnected ? 'success' : 'info'}
              testId="hsh-settings-status"
            >
              {t(
                settings().isConnected
                  ? 'label.hsh-connected'
                  : 'label.hsh-not-connected'
              )}
            </Alert>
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
              autocomplete="off"
              value={form().password}
              helperText={(() => {
                const hint = passwordHint(form(), settings());
                return hint ? t(hint) : undefined;
              })()}
              error={validation.errorFor('password')}
              onInput={e => edit({ password: e.currentTarget.value })}
              disabled={busy() !== undefined}
              data-testid="hsh-settings-password"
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
        )}
      </Show>
    </form>
  );
};
