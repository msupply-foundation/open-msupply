import { createResource, createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gated } from '../../../api/gated';
import type { GraphqlResult } from '../../../api/graphql';
import {
  buildHshInput,
  hshErrorKey,
  hshFieldErrors,
  initialHshForm,
  keepsSavedPassword,
  passwordHint,
  savedHshSettings,
} from './hshForm';
import type { HshSettingsResult } from './hshSettings.generated';

const saved = {
  isEnabled: true,
  url: 'https://hsh.example.org',
  username: 'oms',
  hasPassword: true,
  isConnected: true,
};

const failedIds = (errors: ReturnType<typeof hshFieldErrors>) =>
  errors.filter(error => error.failed).map(error => error.id);

describe('HSH connection form (spec/procurement/hsh/rules.md § Connecting to HSH)', () => {
  // OMS-REG-PRCM-HSH-01.4 — the saved password is never shown; blank keeps it
  it('seeds from the saved connection with a blank password', () => {
    expect(initialHshForm(saved)).toEqual({
      isEnabled: true,
      url: 'https://hsh.example.org',
      username: 'oms',
      password: '',
    });
    expect(initialHshForm(null)).toEqual({
      isEnabled: false,
      url: '',
      username: '',
      password: '',
    });
  });

  it('leaves a blank password out, so the saved one is kept', () => {
    const input = buildHshInput({
      ...initialHshForm(saved),
      url: ' https://x.org ',
    });
    expect(input.password).toBeUndefined();
    expect(input.url).toBe('https://x.org');
    expect(
      buildHshInput({ ...initialHshForm(saved), password: 'new' }).password
    ).toBe('new');
  });

  // OMS-REG-PRCM-HSH-01.3 — the details needed to sign in
  it('needs a password only when none is saved', () => {
    const blank = initialHshForm(null);
    expect(failedIds(hshFieldErrors(blank, false))).toEqual([
      'url',
      'username',
      'password',
    ]);
    expect(
      failedIds(
        hshFieldErrors(
          { ...blank, url: 'https://x.org', username: 'oms' },
          true
        )
      )
    ).toEqual([]);
  });

  // OMS-REG-PRCM-HSH-01.10, -02.8 — a blank password keeps the saved one only
  // while the address and user name are the saved ones
  it('keeps the saved password only for the saved address and user', () => {
    const form = initialHshForm(saved);
    expect(keepsSavedPassword(form, saved)).toBe(true);
    expect(
      keepsSavedPassword({ ...form, url: ' https://hsh.example.org/ ' }, saved)
    ).toBe(true);
    expect(
      keepsSavedPassword({ ...form, url: 'https://other.example.org' }, saved)
    ).toBe(false);
    expect(keepsSavedPassword({ ...form, username: 'someone' }, saved)).toBe(
      false
    );
    expect(keepsSavedPassword(form, { ...saved, hasPassword: false })).toBe(
      false
    );
    expect(keepsSavedPassword(form, null)).toBe(false);
  });

  // OMS-REG-PRCM-HSH-01.11 — the note says when the password is needed again
  it('notes when the password must be entered again', () => {
    const form = initialHshForm(saved);
    expect(passwordHint(form, saved)).toBe('label.hsh-password-saved');
    expect(
      passwordHint({ ...form, url: 'https://other.example.org' }, saved)
    ).toBe('label.hsh-password-needed-again');
    expect(passwordHint({ ...form, username: 'someone' }, saved)).toBe(
      'label.hsh-password-needed-again'
    );
    expect(
      passwordHint(form, { ...saved, hasPassword: false })
    ).toBeUndefined();
    expect(passwordHint(initialHshForm(null), null)).toBeUndefined();
  });

  it('gives each refusal its own message', () => {
    expect(
      hshErrorKey({ __typename: 'HshInvalidCredentials', description: '' })
    ).toBe('error.hsh-invalid-credentials');
    expect(
      hshErrorKey({ __typename: 'HshUserHasNoOrganisation', description: '' })
    ).toBe('error.hsh-no-organisation');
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
