import { beforeEach, describe, expect, it } from 'vitest';
import {
  appReturnPath,
  isConfigurePath,
  rememberAppPath,
  resetAppReturnPath,
} from './appReturnPath';

// Configure takes the whole page (#3326), so "Back to app" is the only way
// out that is drawn: it returns to the screen the user opened Configure from.
describe('where Back to app goes', () => {
  beforeEach(resetAppReturnPath);

  it('goes to the store home when Configure was the first screen opened', () => {
    expect(appReturnPath('store-a')).toBe('/store-a');
  });

  it('returns to the last screen outside Configure, with its query', () => {
    rememberAppPath('store-a', 'inventory/stock', '?query=%7B%22a%22%3A1%7D');
    expect(appReturnPath('store-a')).toBe(
      '/store-a/inventory/stock?query=%7B%22a%22%3A1%7D'
    );
  });

  it('returns to the store home when that was the last screen', () => {
    rememberAppPath('store-a', 'inventory/stock', '');
    rememberAppPath('store-a', '', '');
    expect(appReturnPath('store-a')).toBe('/store-a');
  });

  it('keeps the screen it had while the user moves around Configure', () => {
    rememberAppPath('store-a', 'inventory/stock', '');
    rememberAppPath('store-a', 'configure', '');
    rememberAppPath('store-a', 'configure/units', '');
    rememberAppPath('store-a', 'configure/users/user-1', '?tab=stores');
    expect(appReturnPath('store-a')).toBe('/store-a/inventory/stock');
  });

  it('does not return to an old address that redirects into Configure', () => {
    rememberAppPath('store-a', 'inventory/stock', '');
    // A bookmark of the old Settings page, or of a Manage or Programs screen.
    rememberAppPath('store-a', 'settings', '');
    rememberAppPath('store-a', 'manage/sites', '');
    rememberAppPath('store-a', 'programs/immunisations/program-1', '');
    expect(appReturnPath('store-a')).toBe('/store-a/inventory/stock');
  });

  it('goes to the home of the store Configure is open in, not back to another store', () => {
    rememberAppPath('store-a', 'inventory/stock', '');
    expect(appReturnPath('store-b')).toBe('/store-b');
  });
});

describe('which addresses are inside Configure', () => {
  it('counts the area itself and everything beneath it', () => {
    expect(isConfigurePath('configure')).toBe(true);
    expect(isConfigurePath('configure/units')).toBe(true);
    expect(isConfigurePath('configure/users/user-1')).toBe(true);
  });

  it('does not count the store home or another area', () => {
    expect(isConfigurePath('')).toBe(false);
    expect(isConfigurePath('inventory/stock')).toBe(false);
    // A destination whose name merely starts the same way.
    expect(isConfigurePath('configure-something')).toBe(false);
    expect(isConfigurePath('catalogue/configure')).toBe(false);
  });
});
