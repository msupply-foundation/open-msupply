import { createEffect, createResource, createSignal, Show } from 'solid-js';
import { graphqlFetch } from '../../../api/graphql';
import { gated } from '../../../api/gated';
import { TextField } from '../../../ui/elements/inputs/TextField';
import { PasswordField } from '../../../ui/elements/inputs/PasswordField';
import { ToggleSwitch } from '../../../ui/elements/inputs/ToggleSwitch';
import { Text } from '../../../ui/elements/typography/Text';
import { LabelledValue } from '../../../ui/elements/typography/LabelledValue';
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
  hshConnectedText,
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
 * Health Supply Hub connection (spec/procurement/hsh/ui-surface.md H1) —
 * central server + Server Admin only (gated by the page; the server enforces
 * both). The live HSH unless "Use custom server" is on. Save with the
 * connection on, and Test connection, sign in to HSH with what the form holds;
 * only Save stores it. The password always starts blank and is entered for
 * every test and every save turned on, as in the Synchronisation section; a
 * save turned off needs none and keeps the saved details
 * (OMS-REG-PRCM-HSH-01.20). Turned off, the details and Test connection can't
 * be used (OMS-REG-PRCM-HSH-01.21). Nothing can be edited, saved or tested
 * until the saved connection has loaded: a blank form saved over it would
 * turn the connection off. A save or test shows its one outcome under the
 * fields; the saved organisation shows under the switch.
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

  // Which button was last pressed: Save with the connection off needs
  // nothing, Test always signs in
  const [action, setAction] = createSignal<'save' | 'test'>('save');
  const validation = createFormValidation(() =>
    hshFieldErrors(form(), action())
  );
  const working = () => busy() !== undefined;
  // Turned off, the details are kept but can't be changed or tested
  const detailsDisabled = () => working() || !form().isEnabled;

  const edit = (patch: Partial<HshFormState>) => {
    touched = true;
    setOutcome(undefined);
    setForm({ ...form(), ...patch });
  };

  const failed = (kind: string, message: string): Outcome | undefined =>
    kind === 'unauthenticated' ? undefined : { severity: 'error', message };

  const save = async () => {
    if (busy() || !saved()) return;
    setAction('save');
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
          detail: response.error.description,
        });
      }
    } else {
      setOutcome(failed(result.kind, t(HSH_SAVE_FAILED)));
    }
    setBusy(undefined);
  };

  const testConnection = async () => {
    if (busy() || !saved() || !form().isEnabled) return;
    setAction('test');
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
        <Stack>
          <ToggleSwitch
            label={t('label.hsh-use')}
            checked={form().isEnabled}
            onChange={isEnabled => edit({ isEnabled })}
            disabled={working()}
            testId="hsh-settings-enabled"
          />
          {/* Which HSH organisation the saved connection acts for, so
              support can see it without the password. Plain text, not a
              green status: the save's own success shows under the fields.
              Hidden while the switch is off, saved or not. */}
          <Show when={form().isEnabled && hshConnectedText(saved())}>
            {text => (
              <Text variant="bodySmall" data-testid="hsh-settings-connected">
                {text()}
              </Text>
            )}
          </Show>
          <ToggleSwitch
            label={t('label.hsh-use-custom-server')}
            checked={form().useCustomServer}
            onChange={useCustomServer => edit({ useCustomServer })}
            disabled={detailsDisabled()}
            testId="hsh-settings-custom-server"
          />
          <Show
            when={form().useCustomServer}
            fallback={
              /* The live address stands where the address field goes, so
                 the form keeps its shape when Use custom server flips. */
              <LabelledValue
                variant="field"
                label={t('label.hsh-url')}
                data-testid="hsh-settings-default-url"
              >
                {saved()?.defaultUrl}
              </LabelledValue>
            }
          >
            <TextField
              label={t('label.hsh-url')}
              value={form().url}
              placeholder="https://"
              error={validation.errorFor('url')}
              onInput={e => edit({ url: e.currentTarget.value })}
              disabled={detailsDisabled()}
              data-testid="hsh-settings-url"
            />
          </Show>
          <TextField
            label={t('label.hsh-integration-username')}
            helperText={t('label.hsh-integration-user-helper')}
            value={form().username}
            error={validation.errorFor('username')}
            onInput={e => edit({ username: e.currentTarget.value })}
            disabled={detailsDisabled()}
            data-testid="hsh-settings-username"
          />
          <PasswordField
            label={t('label.hsh-integration-password')}
            // Not "off", which Chrome ignores on a form with a user name and
            // password, filling in the signed-in admin's own login
            autocomplete="new-password"
            value={form().password}
            error={validation.errorFor('password')}
            onInput={e => edit({ password: e.currentTarget.value })}
            disabled={detailsDisabled()}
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
              disabled={busy() === 'save' || !form().isEnabled}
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
