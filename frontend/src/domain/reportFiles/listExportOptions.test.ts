import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The list Export menu without the report permission (#1814): Excel goes
 * through the server's csvToExcel, which needs View reports, so it's offered
 * greyed out with the reason. CSV needs nothing beyond the list itself.
 */

const permissions = new Set<string>();

vi.mock('../../store/storeContext', () => ({
  hasPermission: (permission: string) => permissions.has(permission),
}));
vi.mock('../../intl', () => ({ t: (key: string) => key }));

const { listExportOptions } = await import('./listExportOptions');

afterEach(() => permissions.clear());

const option = (value: string) =>
  listExportOptions().find(o => o.value === value);

describe('listExportOptions', () => {
  // OMS-REG-RPT-09.21
  it('without the report permission, withholds Excel with the reason', () => {
    permissions.add('STORE_ACCESS');
    expect(option('excel')?.disabledReason).toBe(
      'messages.view-reports-not-allowed'
    );
    expect(option('csv')?.disabledReason).toBeUndefined();
  });

  it('with the report permission, offers both', () => {
    permissions.add('REPORT');
    expect(option('excel')?.disabledReason).toBeUndefined();
    expect(option('csv')?.disabledReason).toBeUndefined();
  });
});
