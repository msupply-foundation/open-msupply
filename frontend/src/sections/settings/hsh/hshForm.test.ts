import { describe, expect, it } from 'vitest';
import {
  buildHshInput,
  hshErrorKey,
  hshFieldErrors,
  initialHshForm,
} from './hshForm';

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

  it('gives each refusal its own message', () => {
    expect(
      hshErrorKey({ __typename: 'HshInvalidCredentials', description: '' })
    ).toBe('error.hsh-invalid-credentials');
    expect(
      hshErrorKey({ __typename: 'HshUserHasNoOrganisation', description: '' })
    ).toBe('error.hsh-no-organisation');
  });
});
