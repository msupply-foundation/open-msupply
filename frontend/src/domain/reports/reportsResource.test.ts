import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * What the record-screen form picker offers (spec/reports S4). Without the
 * report permission the reports list is never read — the server would only
 * refuse it, onto the global permission-denied modal — and the picker is told
 * why it has nothing to show (OMS-REG-RPT-12.5).
 */

const permissions = new Set<string>();
const graphqlFetch = vi.fn();

vi.mock('../../store/storeContext', () => ({
  currentStoreId: () => 'store-a',
  hasPermission: (permission: string) => permissions.has(permission),
}));
vi.mock('../../api/graphql', () => ({
  graphqlFetch: (...args: unknown[]) => graphqlFetch(...args),
}));
vi.mock('../../intl', () => ({ locale: () => 'en' }));

const { reportChoices } = await import('./reportsResource');

afterEach(() => {
  permissions.clear();
  graphqlFetch.mockReset();
});

describe('reportChoices', () => {
  // OMS-REG-RPT-12.5
  it('without the report permission, is forbidden and never asks for the list', async () => {
    permissions.add('STORE_ACCESS');
    expect(await reportChoices('OUTBOUND_SHIPMENT')).toEqual({
      kind: 'forbidden',
    });
    expect(graphqlFetch).not.toHaveBeenCalled();
  });

  it("with the report permission, lists the context's reports", async () => {
    permissions.add('REPORT');
    const report = { id: 'outbound-a', name: 'Outbound' };
    graphqlFetch.mockResolvedValue({
      kind: 'success',
      data: { reports: { __typename: 'ReportConnector', nodes: [report] } },
    });
    expect(await reportChoices('OUTBOUND_SHIPMENT')).toEqual({
      kind: 'listed',
      reports: [report],
    });
    expect(graphqlFetch).toHaveBeenCalledTimes(1);
  });
});
