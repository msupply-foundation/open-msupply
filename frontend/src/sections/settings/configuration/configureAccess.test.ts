import { describe, expect, it } from 'vitest';
import { configureReasonKey } from './configureAccess';

const holding =
  (...held: string[]) =>
  (permission: string) =>
    held.includes(permission);

// OMS-REG-SET-05.25, .26 and OMS-REG-MNG-01.2: the reason names the
// permission the user is missing.
describe('configureReasonKey', () => {
  it('allows a user with both permissions', () => {
    expect(
      configureReasonKey(holding('EDIT_CENTRAL_DATA', 'NAME_PROPERTIES_MUTATE'))
    ).toBeUndefined();
  });

  it('names facility properties when only that is missing', () => {
    expect(configureReasonKey(holding('EDIT_CENTRAL_DATA'))).toBe(
      'messages.edit-facility-properties-not-allowed'
    );
  });

  it('names central data when only that is missing', () => {
    expect(configureReasonKey(holding('NAME_PROPERTIES_MUTATE'))).toBe(
      'messages.edit-central-data-not-allowed'
    );
  });

  it('names facility properties when both are missing', () => {
    expect(configureReasonKey(holding())).toBe(
      'messages.edit-facility-properties-not-allowed'
    );
  });
});
