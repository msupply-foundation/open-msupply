import { createResource, createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gated } from '../../../api/gated';
import type { GraphqlResult } from '../../../api/graphql';
import {
  buildHshInput,
  hshConnectedText,
  hshErrorKey,
  hshFieldErrors,
  initialHshForm,
  savedHshSettings,
} from './hshForm';
import type { HshSettingsResult } from './hshSettings.generated';

// The key and its values, so a test sees what the line names
vi.mock('../../../intl', () => ({
  t: (key: string, values?: Record<string, string>) =>
    values ? `${key} ${JSON.stringify(values)}` : key,
}));

const LIVE = 'https://health-supply-hub.msupply.org';

const saved = {
  isEnabled: true,
  url: LIVE,
  defaultUrl: LIVE,
  username: 'oms',
  isConnected: true,
  organisationName: 'Ministry of Health',
};

const failedIds = (errors: ReturnType<typeof hshFieldErrors>) =>
  errors.filter(error => error.failed).map(error => error.id);

describe('HSH connection form (spec/procurement/hsh/rules.md § Connecting to HSH)', () => {
  // OMS-REG-PRCM-HSH-01.7 — the saved password is never shown
  // OMS-REG-PRCM-HSH-01.16 — the live HSH, with no custom server, by default
  it('seeds from the saved connection with a blank password', () => {
    expect(initialHshForm(saved)).toEqual({
      isEnabled: true,
      useCustomServer: false,
      url: '',
      username: 'oms',
      password: '',
    });
    expect(initialHshForm(null)).toEqual({
      isEnabled: false,
      useCustomServer: false,
      url: '',
      username: '',
      password: '',
    });
  });

  // OMS-REG-PRCM-HSH-01.17 — any other saved address, such as one saved
  // before there was a default, is a custom server and is kept
  it('turns "Use custom server" on for an address other than the live one', () => {
    expect(
      initialHshForm({ ...saved, url: 'https://hsh-test.example.org' })
    ).toMatchObject({
      useCustomServer: true,
      url: 'https://hsh-test.example.org',
    });
  });

  it('sends the custom address trimmed, and a blank one for the live HSH', () => {
    const custom = {
      ...initialHshForm(saved),
      useCustomServer: true,
      url: ' https://x.org ',
      password: ' new ',
    };
    expect(buildHshInput(custom)).toEqual({
      isEnabled: true,
      url: 'https://x.org',
      username: 'oms',
      password: ' new ',
    });
    // Off, a custom address typed earlier isn't sent
    expect(buildHshInput({ ...custom, useCustomServer: false }).url).toBe('');
  });

  // OMS-REG-PRCM-HSH-01.20 — turned off, the password isn't sent, so the
  // saved one is kept
  it('leaves the password out when the connection is off', () => {
    const form = { ...initialHshForm(saved), isEnabled: false, password: 'x' };
    expect(buildHshInput(form).password).toBe('');
  });

  // OMS-REG-PRCM-HSH-01.23, -02.9 — signing in needs the user name and
  // password, even with one saved; the address only for a custom server
  it('needs the user name and password to sign in', () => {
    const form = initialHshForm(saved);
    expect(failedIds(hshFieldErrors(form, 'save'))).toEqual(['password']);
    expect(failedIds(hshFieldErrors(form, 'test'))).toEqual(['password']);
    expect(
      failedIds(hshFieldErrors({ ...form, password: 'secret' }, 'save'))
    ).toEqual([]);
    const blank = { ...initialHshForm(null), isEnabled: true };
    expect(failedIds(hshFieldErrors(blank, 'save'))).toEqual([
      'username',
      'password',
    ]);
    expect(
      failedIds(hshFieldErrors({ ...blank, useCustomServer: true }, 'save'))
    ).toEqual(['url', 'username', 'password']);
  });

  // OMS-REG-PRCM-HSH-01.20 — saving it off needs nothing, not even the
  // password; testing it still does
  it('needs nothing to save the connection turned off', () => {
    const off = {
      ...initialHshForm(null),
      useCustomServer: true,
    };
    expect(failedIds(hshFieldErrors(off, 'save'))).toEqual([]);
    expect(failedIds(hshFieldErrors(off, 'test'))).toEqual([
      'url',
      'username',
      'password',
    ]);
  });

  // OMS-REG-PRCM-HSH-01.19 — the organisation once saved turned on; nothing
  // for a connection saved before it was kept, or turned off
  it('names the saved organisation and user', () => {
    expect(hshConnectedText(saved)).toBe(
      'messages.hsh-connected {"organisation":"Ministry of Health","username":"oms"}'
    );
    expect(
      hshConnectedText({ ...saved, organisationName: null })
    ).toBeUndefined();
    expect(
      hshConnectedText({ ...saved, isEnabled: false, isConnected: false })
    ).toBeUndefined();
    // Nothing while the saved connection is still loading
    expect(hshConnectedText(undefined)).toBeUndefined();
  });

  it('gives each refusal its own message', () => {
    expect(
      hshErrorKey({ __typename: 'HshInvalidCredentials', description: '' })
    ).toBe('error.hsh-invalid-credentials');
    expect(
      hshErrorKey({ __typename: 'HshUserHasNoOrganisation', description: '' })
    ).toBe('error.hsh-no-organisation');
    expect(
      hshErrorKey({ __typename: 'HshUnexpectedResponse', description: '' })
    ).toBe('error.hsh-unexpected-response');
    // OMS-REG-PRCM-HSH-01.22, -02.13
    expect(
      hshErrorKey({ __typename: 'HshNotIntegrationUser', description: '' })
    ).toBe('error.hsh-not-integration-user');
  });
});

/*
 * The section shows its fields, Save and Test connection only once the saved
 * connection has loaded (HshSection reads it as `gated(resource)`). While the
 * read is in flight, or after it failed, there is nothing to edit, so a blank
 * form can never be saved over the real connection.
 */
describe('HSH saved connection read', () => {
  let dispose: (() => void) | undefined;
  afterEach(() => {
    dispose?.();
    dispose = undefined;
  });

  const read = (fetch: () => Promise<GraphqlResult<HshSettingsResult>>) =>
    createRoot(d => {
      dispose = d;
      const [resource] = createResource(async () =>
        savedHshSettings(await fetch())
      );
      return resource;
    });

  it('has the saved connection once the read succeeds', async () => {
    const resource = read(async () => ({
      kind: 'success',
      data: { centralServer: { hsh: { settings: saved } } },
    }));
    await vi.waitFor(() => expect(resource.state).toBe('ready'));
    expect(gated(resource)).toEqual(saved);
  });

  it('has nothing to edit while the read is in flight', () => {
    const resource = read(() => new Promise(() => {}));
    expect(resource.state).toBe('pending');
    expect(gated(resource)).toBeUndefined();
  });

  it.each(['unexpectedError', 'forbidden', 'unauthenticated'] as const)(
    'has nothing to edit after the read fails (%s)',
    async kind => {
      const resource = read(async () => ({ kind }));
      await vi.waitFor(() => expect(resource.state).toBe('ready'));
      expect(gated(resource)).toBeUndefined();
    }
  );
});
