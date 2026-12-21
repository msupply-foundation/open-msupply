import { describe, expect, it, vi } from 'vitest';

// OMS-REG-SYNC-03.31: when a run completes, every app-wide cache of synced
// data is marked stale, so a record the sync delivered shows without a reload
// (#2828: a reason added in mSupply stayed missing from every Reason list).
// Each cache module is mocked at its own seam; the caches' refetch-if-read
// behaviour is storeScopedResource's and customFieldsResource's own tests.

const invalidated = vi.hoisted(() => [] as string[]);
const cache = (name: string) => ({
  invalidate: () => invalidated.push(name),
});

vi.mock('../domain/campaign/campaignsResource', () => ({
  campaignsResource: cache('campaigns'),
}));
vi.mock('../domain/clinician/clinicianResource', () => ({
  cliniciansResource: cache('clinicians'),
}));
vi.mock('../domain/currency/currencyResource', () => ({
  currenciesResource: cache('currencies'),
}));
vi.mock('../domain/customFields/customFieldsResource', () => ({
  invalidateCustomFieldDefinitions: () =>
    invalidated.push('custom field definitions'),
}));
vi.mock('../domain/masterList/masterListResource', () => ({
  masterListsResource: cache('master lists'),
}));
vi.mock('../domain/program/programResource', () => ({
  programRegistriesResource: cache('program registries'),
  programsResource: cache('programs'),
}));
vi.mock('../domain/reasonOptions/reasonOptionsResource', () => ({
  reasonOptionsResource: cache('reasons'),
}));
vi.mock('../domain/shippingMethod/shippingMethodResource', () => ({
  shippingMethodsResource: cache('shipping methods'),
}));
vi.mock('../domain/vvmStatus/vvmStatusResource', () => ({
  vvmStatusesResource: cache('VVM statuses'),
}));
vi.mock('./createTableConfig', () => ({
  invalidateGlobalTableConfigs: () => invalidated.push('global table configs'),
}));

describe('invalidateSharedCaches', () => {
  it('marks every app-wide cache of synced data stale, reasons included', async () => {
    const { invalidateSharedCaches } = await import('./sharedCaches');
    invalidateSharedCaches();
    expect([...invalidated].sort()).toEqual(
      [
        'campaigns',
        'clinicians',
        'currencies',
        'custom field definitions',
        'global table configs',
        'master lists',
        'program registries',
        'programs',
        'reasons',
        'shipping methods',
        'VVM statuses',
      ].sort()
    );
  });
});
