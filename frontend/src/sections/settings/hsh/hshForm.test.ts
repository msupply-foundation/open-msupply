import { createResource, createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gated } from '../../../api/gated';
import type { GraphqlResult } from '../../../api/graphql';
import {
  buildHshInput,
  hshErrorKey,
  hshFieldErrors,
  initialHshForm,
  savedHshSettings,
} from './hshForm';
import type { HshSettingsResult } from './hshSettings.generated';

const saved = {
  isEnabled: true,
  url: 'https://hsh.example.org',
  username: 'oms',
  webUrl: 'http://localhost:3006',
};

const failedIds = (errors: ReturnType<typeof hshFieldErrors>) =>
  errors.filter(error => error.failed).map(error => error.id);

describe('HSH connection form (spec/procurement/hsh/rules.md § Connecting to HSH)', () => {
  // OMS-REG-PRCM-HSH-01.7 — the saved password is never shown
  it('seeds from the saved connection with a blank password', () => {
    expect(initialHshForm(saved)).toEqual({
      isEnabled: true,
      url: 'https://hsh.example.org',
      username: 'oms',
      password: '',
      webUrl: 'http://localhost:3006',
    });
    expect(initialHshForm(null)).toEqual({
      isEnabled: false,
      url: '',
      username: '',
      password: '',
      webUrl: '',
    });
  });

  it('sends the details trimmed, with the password as entered', () => {
    const input = buildHshInput({
      ...initialHshForm(saved),
      url: ' https://x.org ',
      password: ' new ',
      webUrl: ' http://localhost:3006 ',
    });
    expect(input.url).toBe('https://x.org');
    expect(input.webUrl).toBe('http://localhost:3006');
    expect(input.password).toBe(' new ');
  });

  // OMS-REG-PRCM-HSH-01.12, -02.9 — the password is needed for every save and
  // test, even with one saved
  it('always needs the password', () => {
    const form = initialHshForm(saved);
    expect(failedIds(hshFieldErrors(form, true))).toEqual(['password']);
    expect(failedIds(hshFieldErrors(form, false))).toEqual(['password']);
    expect(
      failedIds(hshFieldErrors({ ...form, password: 'secret' }, true))
    ).toEqual([]);
  });

  // OMS-REG-PRCM-HSH-01.3 — the address and user name, when the connection is
  // on, and for a test
  it('needs the address and user name only when asked to', () => {
    const blank = { ...initialHshForm(null), password: 'secret' };
    expect(failedIds(hshFieldErrors(blank, true))).toEqual(['url', 'username']);
    expect(failedIds(hshFieldErrors(blank, false))).toEqual([]);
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
  });

  // OMS-REG-PRCM-HSH-01.15
  it('says when the website address is refused', () => {
    expect(
      hshErrorKey({ __typename: 'HshInvalidWebUrl', description: '' })
    ).toBe('error.hsh-invalid-web-url');
  });

  // OMS-REG-PRCM-HSH-01.14 — optional: a blank website saves
  it('never requires the website address', () => {
    const form = { ...initialHshForm(saved), password: 'secret', webUrl: '' };
    expect(failedIds(hshFieldErrors(form, true))).toEqual([]);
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
