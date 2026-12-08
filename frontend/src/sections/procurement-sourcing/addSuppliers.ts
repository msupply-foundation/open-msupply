import { t, tPlural } from '@/intl';
import {
  buildCustomFieldDynamicFilter,
  type CustomFieldFilterState,
} from '@/domain/customFields/filter';
import type { CustomFieldDef } from '@/domain/customFields/parse';
import type {
  InsertTenderSuppliersResult,
  InvitableSupplierRowFragment,
  TenderInvitableSuppliersVariables,
} from './tenderSuppliers.generated';

// The Add suppliers window's rules as pure functions (spec/procurement/sourcing
// ui-surface SR2): what it lists, how it is narrowed, how ticking works on a
// direct-contracting tender, and what its footer says.

export type InvitableSupplier = InvitableSupplierRowFragment;

/** The supplier custom-field scope the supplier list filters on. */
export const SUPPLIER_SCOPE = 'supplier';

export type AddSuppliersNarrowing = {
  search: string;
  customFields: CustomFieldFilterState;
};

export const NOTHING_NARROWED: AddSuppliersNarrowing = {
  search: '',
  customFields: {},
};

/** The window opens with nothing narrowed and no supplier ticked. */
export const openWindowState = (): {
  narrowing: AddSuppliersNarrowing;
  ticked: string[];
} => ({ narrowing: NOTHING_NARROWED, ticked: [] });

/** The query's filter: the name-or-code search and the custom-field filters. */
export const invitableFilter = (
  narrowing: AddSuppliersNarrowing,
  defs: CustomFieldDef[]
): TenderInvitableSuppliersVariables['filter'] => {
  const search = narrowing.search.trim();
  const dynamicFilter = buildCustomFieldDynamicFilter(
    narrowing.customFields,
    defs
  );
  if (!search && !dynamicFilter) return undefined;
  return {
    ...(search ? { codeOrName: { like: search } } : {}),
    // Codegen types the JSON scalar as a string; the server takes the object.
    ...(dynamicFilter
      ? { dynamicFilter: dynamicFilter as unknown as string }
      : {}),
  };
};

export const isNarrowed = (narrowing: AddSuppliersNarrowing): boolean =>
  narrowing.search.trim() !== '' ||
  Object.values(narrowing.customFields).some(value => value != null);

/**
 * The suppliers the window lists: those the server says can be invited,
 * without any that is a store, on hold, or already invited (one invited since
 * the list was read).
 */
export const listedSuppliers = (
  nodes: readonly InvitableSupplier[],
  invitedNameIds: readonly string[]
): InvitableSupplier[] =>
  nodes.filter(
    node => !node.store && !node.isOnHold && !invitedNameIds.includes(node.id)
  );

/** The empty list's line: narrowed to nothing, or a store with none. */
export const emptyMessage = (narrowed: boolean): string =>
  t(
    narrowed
      ? 'tender.sourcing.no-suppliers-match'
      : 'tender.sourcing.no-suppliers-to-invite'
  );

export const windowTitle = (direct: boolean): string =>
  t(
    direct
      ? 'tender.sourcing.add-the-supplier'
      : 'tender.sourcing.add-suppliers'
  );

/**
 * The ticked suppliers after the table reports a change. On a
 * direct-contracting tender only one can be ticked: ticking one unticks any
 * other, and the header's select-all ticks nothing.
 */
export const nextTicked = (
  previous: readonly string[],
  next: readonly string[],
  direct: boolean
): string[] => {
  if (!direct) return [...next];
  const added = next.filter(id => !previous.includes(id));
  if (added.length === 1) return added;
  if (added.length > 1) return [...previous];
  return next.slice(0, 1);
};

/** A row click ticks or unticks its supplier. */
export const toggleTicked = (
  ticked: readonly string[],
  id: string,
  direct: boolean
): string[] =>
  ticked.includes(id)
    ? ticked.filter(other => other !== id)
    : nextTicked(ticked, [...ticked, id], direct);

/** The footer's Add: "Add", or "Add n suppliers" when more than one. */
export const addLabel = (tickedCount: number): string =>
  tickedCount > 1
    ? tPlural('tender.sourcing.add-n-suppliers', tickedCount)
    : t('button.add');

export const addDisabled = (tickedCount: number): boolean => tickedCount === 0;

/** Why an invite was refused, or undefined when it succeeded. */
export const inviteError = (
  response: InsertTenderSuppliersResult['insertTenderSuppliers']
): string | undefined =>
  response.__typename === 'InsertTenderSuppliersError'
    ? response.error.description
    : undefined;
