import { beforeEach, describe, expect, it, vi } from 'vitest';

// Which store's permissions each central-admin gate reads: the store the user
// is logged into, or all their stores, matching where the server checks that
// write (spec/ui-standards/validation.md § permission gating). The user here
// holds every write permission in ANOTHER store only, so a gate that reads the
// wrong scope gives the wrong answer: an any-store gate must allow, an
// entered-store gate must refuse.

const WRITE_PERMISSIONS = [
  'EDIT_CENTRAL_DATA',
  'NAME_PROPERTIES_MUTATE',
  'ASSET_CATALOGUE_ITEM_MUTATE',
  'ASSET_MUTATE',
];

const state = {
  entered: new Set<string>(),
  anyStore: new Set<string>(),
};

const holdsIn = (scope: 'entered-store' | 'any-store') => (p: string) =>
  (scope === 'any-store' ? state.anyStore : state.entered).has(p);

vi.mock('@/store/storeContext', () => ({
  holdsIn,
  hasPermission: (p: string) => state.entered.has(p),
  hasPermissionInAnyStore: (p: string) => state.anyStore.has(p),
  centralDataEditReason: (scope: 'entered-store' | 'any-store') =>
    holdsIn(scope)('EDIT_CENTRAL_DATA')
      ? undefined
      : 'messages.edit-central-data-not-allowed',
}));
vi.mock('@/api/serverInfo', () => ({ isCentralServer: () => true }));
vi.mock('@/intl', () => ({ t: (key: string) => key }));

const { courseEditReason, courseDeleteReason } =
  await import('@/sections/immunisation-programs/courseAccess');
const { campaignEditReason } =
  await import('@/sections/campaigns/campaignAccess');
const { catalogueAddReason, catalogueDeleteReason, reasonWriteReason } =
  await import('@/sections/asset-catalogue/access');

describe('a user with the write permissions in another store only', () => {
  beforeEach(() => {
    state.entered = new Set(['STORE_ACCESS']);
    state.anyStore = new Set(['STORE_ACCESS', ...WRITE_PERMISSIONS]);
  });

  // Checked by the server across all the user's stores: allowed.
  it('can write activities (OMS-REG-MNG-04.40)', () => {
    expect(campaignEditReason()).toBeUndefined();
  });

  it('can delete a vaccine course (OMS-REG-IMM-01.71)', () => {
    expect(courseDeleteReason()).toBeUndefined();
  });

  it('can delete catalogue items and write log reasons (OMS-REG-CAT-09.12, 03.30)', () => {
    expect(catalogueDeleteReason()).toBeUndefined();
    expect(reasonWriteReason()).toBeUndefined();
  });

  // Checked by the server in the store the user is logged into: refused.
  it('cannot create or save a vaccine course (OMS-REG-IMM-01.69)', () => {
    expect(courseEditReason()).toBe('messages.edit-central-data-not-allowed');
  });

  it('cannot add catalogue items (OMS-REG-CAT-09.12)', () => {
    expect(catalogueAddReason()).toBe(
      'messages.edit-equipment-catalogue-not-allowed'
    );
  });
});

describe('a user with the write permissions in the logged-in store', () => {
  beforeEach(() => {
    state.entered = new Set(['STORE_ACCESS', ...WRITE_PERMISSIONS]);
    state.anyStore = new Set(state.entered);
  });

  it('can do every write', () => {
    expect(campaignEditReason()).toBeUndefined();
    expect(courseEditReason()).toBeUndefined();
    expect(courseDeleteReason()).toBeUndefined();
    expect(catalogueAddReason()).toBeUndefined();
    expect(catalogueDeleteReason()).toBeUndefined();
    expect(reasonWriteReason()).toBeUndefined();
  });
});
