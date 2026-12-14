import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSchema, isEnumType } from 'graphql';
// The pinned schema the generated UserPermission union is built from.
import schemaSdl from '@/../../server/schema.graphql?raw';
import commonEn from '@/intl/locales/en/common.json';
import { hasTranslation, setDictionaries, setLocale } from '@/intl/intl';
import {
  PERMISSION_GROUP,
  PERMISSION_GROUP_IDS,
  groupPermissions,
  grantablePermissions,
  pascalName,
  permissionLabel,
  readablePermission,
  samePermissions,
  type UserPermission,
} from './permissionGroups';

const enumValues = (): string[] => {
  const type = buildSchema(schemaSdl).getType('UserPermission');
  if (!type || !isEnumType(type)) throw new Error('no UserPermission enum');
  return type.getValues().map(value => value.name);
};

describe('grouping the permissions', () => {
  it('puts every UserPermission value in exactly one group', () => {
    const all = enumValues();
    // Every enum value is placed, and nothing that is not one.
    expect(Object.keys(PERMISSION_GROUP).sort()).toEqual([...all].sort());
    // Built from the whole enum, each value shows exactly once, and none
    // falls through to Other.
    const shown = groupPermissions(
      Object.keys(PERMISSION_GROUP) as UserPermission[]
    );
    const flat = shown.flatMap(group => group.permissions);
    expect(flat).toHaveLength(all.length);
    expect(new Set(flat).size).toBe(all.length);
    expect(shown.some(group => group.id === 'other')).toBe(false);
  });

  it('shows the groups in their order, leaving out empty ones', () => {
    const shown = groupPermissions([
      'REPORT',
      'STOCK_LINE_QUERY',
      'TENDER_QUERY',
    ]);
    expect(shown.map(group => group.id)).toEqual([
      'stock',
      'tenders',
      'reports',
    ]);
    const order = PERMISSION_GROUP_IDS.filter(id =>
      shown.some(group => group.id === id)
    );
    expect(shown.map(group => group.id)).toEqual(order);
  });

  it('orders a group by the map, viewing before changing', () => {
    const [stock] = groupPermissions([
      'STOCK_LINE_MUTATE',
      'LOCATION_MUTATE',
      'STOCK_LINE_QUERY',
    ]);
    expect(stock?.permissions).toEqual([
      'STOCK_LINE_QUERY',
      'STOCK_LINE_MUTATE',
      'LOCATION_MUTATE',
    ]);
  });

  it('puts a permission this build does not know in Other', () => {
    // A newer server's permission: not in the generated union.
    const newer = 'FLY_DRONES' as UserPermission;
    const shown = groupPermissions(['REPORT', newer]);
    expect(shown.at(-1)).toEqual({ id: 'other', permissions: [newer] });
  });

  it('lists a permission offered twice once', () => {
    expect(groupPermissions(['REPORT', 'REPORT'])).toEqual([
      { id: 'reports', permissions: ['REPORT'] },
    ]);
  });
});

describe('labelling a permission', () => {
  beforeAll(() => {
    setLocale('en');
    setDictionaries({ en: commonEn });
  });
  afterAll(() => setDictionaries({}));

  it('builds the app label key from the enum value', () => {
    expect(pascalName('STOCKTAKE_MUTATE')).toBe('StocktakeMutate');
    expect(pascalName('REPORT')).toBe('Report');
  });

  it('uses the app label where there is one', () => {
    expect(permissionLabel('STOCKTAKE_MUTATE')).toBe('Edit stocktakes');
  });

  it('labels the permissions the app had no label for', () => {
    expect(permissionLabel('PRESCRIPTION_REQUEST_QUERY')).toBe(
      'View prescription requests'
    );
  });

  it('falls back to a readable form of an unknown value', () => {
    expect(readablePermission('FLY_DRONES')).toBe('Fly drones');
    expect(permissionLabel('FLY_DRONES' as UserPermission)).toBe('Fly drones');
  });

  it('has a translated name for every known permission', () => {
    const labelledHere = [
      'PRESCRIPTION_REQUEST_QUERY',
      'PRESCRIPTION_REQUEST_MUTATE',
    ];
    const unlabelled = Object.keys(PERMISSION_GROUP).filter(
      permission =>
        !labelledHere.includes(permission) &&
        !hasTranslation(`permission.${pascalName(permission)}`)
    );
    expect(unlabelled).toEqual([]);
  });
});

describe('a store’s permission set', () => {
  it('leaves out store access', () => {
    expect(grantablePermissions(['STORE_ACCESS', 'REPORT'])).toEqual([
      'REPORT',
    ]);
  });

  it('compares sets regardless of order', () => {
    expect(
      samePermissions(['REPORT', 'LOG_QUERY'], ['LOG_QUERY', 'REPORT'])
    ).toBe(true);
    expect(samePermissions(['REPORT'], ['REPORT', 'LOG_QUERY'])).toBe(false);
  });
});
