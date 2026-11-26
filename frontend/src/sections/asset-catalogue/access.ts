import { isCentralServer } from '@/api/serverInfo';
import { t } from '@/intl';
import {
  holdsIn,
  type PermissionScope,
  type UserPermission,
} from '@/store/storeContext';

// Who may write the asset catalogue (spec/asset-catalogue › rules § access).
//
// Two gates, treated differently because the user can act on only one of them
// (ui-standards/controls § blocked affordances):
// • the CENTRAL SERVER — nothing on a remote site can make it central, so the
//   write affordances are simply not rendered there (`writesOffered`);
// • the PERMISSIONS — standing state the user holds or not, mirrored as a
//   reason: without them each write stays on screen, disabled, with the
//   reason beside it (`*WriteReason`; ui-standards/validation § permission
//   gating). The server enforces both regardless.

/** The permission each write needs, in the store context's spelling and the
 *  PascalCase the permission-denied modal humanises (the wire's
 *  `HasPermission(...)` form). */
type Requirement = { held: UserPermission; wire: string };

const CATALOGUE_ITEM_MUTATE: Requirement = {
  held: 'ASSET_CATALOGUE_ITEM_MUTATE',
  wire: 'AssetCatalogueItemMutate',
};
const ASSET_MUTATE: Requirement = { held: 'ASSET_MUTATE', wire: 'AssetMutate' };
const EDIT_CENTRAL_DATA: Requirement = {
  held: 'EDIT_CENTRAL_DATA',
  wire: 'EditCentralData',
};

/** Adding or deleting catalogue items. */
export const CATALOGUE_WRITE: readonly Requirement[] = [
  CATALOGUE_ITEM_MUTATE,
  EDIT_CENTRAL_DATA,
];
/** Creating or deleting log reasons. */
export const REASON_WRITE: readonly Requirement[] = [
  ASSET_MUTATE,
  EDIT_CENTRAL_DATA,
];

/** The requirements the user lacks, in wire spelling — empty when permitted.
 *  Pure over `holds` so the rule is testable without a store context. */
export const missingFor = (
  required: readonly Requirement[],
  holds: (permission: UserPermission) => boolean
): string[] => required.filter(r => !holds(r.held)).map(r => r.wire);

/** Whether this server offers the vertical's writes at all. */
export const writesOffered = (): boolean => isCentralServer();

/** Which reason a write the user lacks gets: `central` when Edit central
 *  data is the only permission missing (the user holds the area's own
 *  permission, so naming the area would contradict it), `area` when the
 *  area's own permission is missing, undefined when nothing is. Pure over
 *  `holds`, like `missingFor`. */
export const reasonFor = (
  required: readonly Requirement[],
  holds: (permission: UserPermission) => boolean
): 'central' | 'area' | undefined => {
  const missing = missingFor(required, holds);
  if (missing.length === 0) return undefined;
  return missing.length === 1 && missing[0] === EDIT_CENTRAL_DATA.wire
    ? 'central'
    : 'area';
};

const writeReason = (
  required: readonly Requirement[],
  scope: PermissionScope,
  areaReason: () => string
): string | undefined => {
  switch (reasonFor(required, holdsIn(scope))) {
    case 'central':
      return t('messages.edit-central-data-not-allowed');
    case 'area':
      return areaReason();
    default:
      return undefined;
  }
};

// Which store's permissions the server checks each write against: adding a
// catalogue item in the entered store; deleting one, and creating or deleting
// a log reason, across all the user's stores (the server passes no store).

/** Why the user can't add catalogue items (Import), or undefined when they
 *  can. */
export const catalogueAddReason = (): string | undefined =>
  writeReason(CATALOGUE_WRITE, 'entered-store', () =>
    t('messages.edit-equipment-catalogue-not-allowed')
  );

/** Why the user can't delete catalogue items, or undefined when they can. */
export const catalogueDeleteReason = (): string | undefined =>
  writeReason(CATALOGUE_WRITE, 'any-store', () =>
    t('messages.edit-equipment-catalogue-not-allowed')
  );

/** Why the user can't create or delete log reasons, or undefined when they
 *  can. */
export const reasonWriteReason = (): string | undefined =>
  writeReason(REASON_WRITE, 'any-store', () =>
    t('messages.edit-asset-log-reasons-not-allowed')
  );
