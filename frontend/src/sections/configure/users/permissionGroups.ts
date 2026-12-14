import { hasTranslation, t, type LocaleKey } from '@/intl';
import type { CentralUserDetailFragment } from './users.generated';

/*
 * Configure › Users › Permissions per store — the permissions a user can be
 * given, grouped by the area of the app they open (#3326), the way the
 * Configure prototype's Groups page grouped the real list.
 *
 * PERMISSION_GROUP is a Record over the whole generated UserPermission enum,
 * so every permission is in exactly one group by construction, and the
 * compiler stops a build when the server adds one until it is placed. At run
 * time a permission this build has never heard of (a newer server) lands in
 * Other, so it can still be given. permissionGroups.test.ts checks the map
 * against the pinned schema too.
 */

export type UserPermission =
  CentralUserDetailFragment['stores'][number]['permissions'][number];

/** The groups, in the order the card shows them. */
export const PERMISSION_GROUP_IDS = [
  'stock',
  'stocktakes',
  'shipments',
  'requisitions',
  'purchasing',
  'tenders',
  'dispensing',
  'cold-chain',
  'equipment',
  'catalogue',
  'reports',
  'admin',
  'other',
] as const;

export type PermissionGroupId = (typeof PERMISSION_GROUP_IDS)[number];

export const PERMISSION_GROUP_LABEL_KEYS: Record<PermissionGroupId, LocaleKey> =
  {
    stock: 'configure.users.group.stock',
    stocktakes: 'configure.users.group.stocktakes',
    shipments: 'configure.users.group.shipments',
    requisitions: 'configure.users.group.requisitions',
    purchasing: 'configure.users.group.purchasing',
    tenders: 'configure.users.group.tenders',
    dispensing: 'configure.users.group.dispensing',
    'cold-chain': 'configure.users.group.cold-chain',
    equipment: 'configure.users.group.equipment',
    catalogue: 'configure.users.group.catalogue',
    reports: 'configure.users.group.reports',
    admin: 'configure.users.group.admin',
    other: 'configure.users.group.other',
  };

/** Each permission's group. Within a group, permissions show in this order
 *  (viewing before changing). Other is for permissions not listed here. */
export const PERMISSION_GROUP: Record<
  UserPermission,
  Exclude<PermissionGroupId, 'other'>
> = {
  STOCK_LINE_QUERY: 'stock',
  STOCK_LINE_MUTATE: 'stock',
  CREATE_REPACK: 'stock',
  INVENTORY_ADJUSTMENT_MUTATE: 'stock',
  LOCATION_MUTATE: 'stock',
  STOCKTAKE_QUERY: 'stocktakes',
  STOCKTAKE_MUTATE: 'stocktakes',
  INBOUND_SHIPMENT_QUERY: 'shipments',
  INBOUND_SHIPMENT_MUTATE: 'shipments',
  INBOUND_SHIPMENT_VERIFY: 'shipments',
  OUTBOUND_SHIPMENT_QUERY: 'shipments',
  OUTBOUND_SHIPMENT_MUTATE: 'shipments',
  SUPPLIER_RETURN_QUERY: 'shipments',
  SUPPLIER_RETURN_MUTATE: 'shipments',
  CUSTOMER_RETURN_QUERY: 'shipments',
  CUSTOMER_RETURN_MUTATE: 'shipments',
  CANCEL_FINALISED_INVOICES: 'shipments',
  REQUISITION_QUERY: 'requisitions',
  REQUISITION_MUTATE: 'requisitions',
  REQUISITION_SEND: 'requisitions',
  REQUISITION_CREATE_OUTBOUND_SHIPMENT: 'requisitions',
  RNR_FORM_QUERY: 'requisitions',
  RNR_FORM_MUTATE: 'requisitions',
  PURCHASE_ORDER_QUERY: 'purchasing',
  PURCHASE_ORDER_MUTATE: 'purchasing',
  PURCHASE_ORDER_AUTHORISE: 'purchasing',
  PURCHASE_ORDER_FINALISE: 'purchasing',
  INBOUND_SHIPMENT_EXTERNAL_QUERY: 'purchasing',
  INBOUND_SHIPMENT_EXTERNAL_MUTATE: 'purchasing',
  INBOUND_SHIPMENT_EXTERNAL_AUTHORISE: 'purchasing',
  INBOUND_SHIPMENT_EXTERNAL_VERIFY: 'purchasing',
  TENDER_QUERY: 'tenders',
  TENDER_MUTATE: 'tenders',
  TENDER_CONFIRM: 'tenders',
  TENDER_QUOTE_QUERY: 'tenders',
  TENDER_QUOTE_MUTATE: 'tenders',
  TENDER_CONTRACT_QUERY: 'tenders',
  PATIENT_QUERY: 'dispensing',
  PATIENT_MUTATE: 'dispensing',
  PRESCRIPTION_QUERY: 'dispensing',
  PRESCRIPTION_MUTATE: 'dispensing',
  PRESCRIPTION_REQUEST_QUERY: 'dispensing',
  PRESCRIPTION_REQUEST_MUTATE: 'dispensing',
  DOCUMENT_QUERY: 'dispensing',
  DOCUMENT_MUTATE: 'dispensing',
  MUTATE_CLINICIAN: 'dispensing',
  SENSOR_QUERY: 'cold-chain',
  SENSOR_MUTATE: 'cold-chain',
  TEMPERATURE_LOG_QUERY: 'cold-chain',
  TEMPERATURE_BREACH_QUERY: 'cold-chain',
  COLD_CHAIN_API: 'cold-chain',
  VIEW_AND_EDIT_VVM_STATUS: 'cold-chain',
  ASSET_QUERY: 'equipment',
  ASSET_MUTATE: 'equipment',
  ASSET_MUTATE_VIA_DATA_MATRIX: 'equipment',
  ASSET_STATUS_MUTATE: 'equipment',
  ASSET_CATALOGUE_ITEM_MUTATE: 'equipment',
  ITEM_MUTATE: 'catalogue',
  ITEM_NAMES_CODES_AND_UNITS_MUTATE: 'catalogue',
  NAME_PROPERTIES_MUTATE: 'catalogue',
  REPORT: 'reports',
  LOG_QUERY: 'reports',
  // Store access is not given here (having the store is having it), so the
  // server leaves it out of permissionTypes; placed for completeness.
  STORE_ACCESS: 'admin',
  SERVER_ADMIN: 'admin',
  EDIT_CENTRAL_DATA: 'admin',
};

const ORDER = new Map(Object.keys(PERMISSION_GROUP).map((p, i) => [p, i]));

const GROUP_BY_PERMISSION = new Map<string, PermissionGroupId>(
  Object.entries(PERMISSION_GROUP)
);

const groupOf = (permission: string): PermissionGroupId =>
  GROUP_BY_PERMISSION.get(permission) ?? 'other';

export interface PermissionGroup {
  id: PermissionGroupId;
  permissions: UserPermission[];
}

/**
 * The permissions the server offers, in their groups and in order. A group
 * with none offered is left out; one this build does not know goes in Other.
 */
export const groupPermissions = (
  offered: readonly UserPermission[]
): PermissionGroup[] => {
  const unique = [...new Set(offered)];
  return PERMISSION_GROUP_IDS.map(id => ({
    id,
    permissions: unique
      .filter(permission => groupOf(permission) === id)
      .sort(
        (a, b) =>
          (ORDER.get(a) ?? Infinity) - (ORDER.get(b) ?? Infinity) ||
          a.localeCompare(b)
      ),
  })).filter(group => group.permissions.length > 0);
};

/** `STOCKTAKE_MUTATE` → `StocktakeMutate`, the app's permission label key. */
export const pascalName = (permission: string): string =>
  permission
    .toLowerCase()
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');

/** `PRESCRIPTION_REQUEST_QUERY` → `Prescription request query`, for a
 *  permission the app has no label for. */
export const readablePermission = (permission: string): string => {
  const words = permission.toLowerCase().split('_').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Labels the app's `permission.*` catalogue does not have yet. */
const EXTRA_LABEL_KEYS: Partial<Record<UserPermission, LocaleKey>> = {
  PRESCRIPTION_REQUEST_QUERY:
    'configure.users.permission.prescription-request-query',
  PRESCRIPTION_REQUEST_MUTATE:
    'configure.users.permission.prescription-request-mutate',
};

/** The permission's translated name, or a readable form of its value. */
export const permissionLabel = (permission: UserPermission): string => {
  const extra = EXTRA_LABEL_KEYS[permission];
  if (extra) return t(extra);
  const key = `permission.${pascalName(permission)}`;
  return hasTranslation(key)
    ? t(key as LocaleKey)
    : readablePermission(permission);
};

/** A store's permissions, as the card ticks them: store access left out
 *  (having the store is having it). */
export const grantablePermissions = (
  permissions: readonly UserPermission[]
): UserPermission[] =>
  permissions.filter(permission => permission !== 'STORE_ACCESS');

/** Whether two sets of permissions are the same, order aside. */
export const samePermissions = (
  a: readonly UserPermission[],
  b: readonly UserPermission[]
): boolean => {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every(p => right.has(p));
};
