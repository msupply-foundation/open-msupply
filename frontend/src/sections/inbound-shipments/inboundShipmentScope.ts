import { hasPermission, type UserPermission } from '../../store/storeContext';
import { t } from '../../intl';

// The two inbound-shipment permission scopes (spec/inbound-shipments
// › contract → permissions). Every read's `type` argument is BOTH a node filter
// and the permission selector, and the two scopes are disjoint buckets split
// purely by whether a shipment carries a `purchaseOrderId`:
//   - INBOUND_SHIPMENT          — plain scope: manual + transfer
//                                 (purchaseOrderId IS NULL)
//   - INBOUND_SHIPMENT_EXTERNAL — external scope: PO-linked
//                                 (purchaseOrderId IS NOT NULL)
// ⚠️ "external" here means PO-LINKED, not "external supplier": a manual
// shipment against an external (non-store) supplier is in the PLAIN scope.
export type InboundScope = 'INBOUND_SHIPMENT' | 'INBOUND_SHIPMENT_EXTERNAL';

// The query scopes the current user actually holds. The list requests exactly
// these — requesting a scope the user lacks refuses the WHOLE list (no partial
// result), and the detail fetch probes these — so a user sees precisely the
// shipments their scopes cover (contract → how the scope selector gates each
// read). Reactive: reads hasPermission (scoped to the entered store).
export const heldInboundQueryScopes = (): InboundScope[] => {
  const scopes: InboundScope[] = [];
  if (hasPermission('INBOUND_SHIPMENT_QUERY')) scopes.push('INBOUND_SHIPMENT');
  if (hasPermission('INBOUND_SHIPMENT_EXTERNAL_QUERY'))
    scopes.push('INBOUND_SHIPMENT_EXTERNAL');
  return scopes;
};

// The scope a shipment belongs to, from its own purchaseOrderId — the value the
// listing carries so a detail fetch can pick the right `type` without a probe.
export const scopeOf = (
  purchaseOrderId: string | null | undefined
): InboundScope =>
  purchaseOrderId != null ? 'INBOUND_SHIPMENT_EXTERNAL' : 'INBOUND_SHIPMENT';

export const isExternalScope = (scope: InboundScope): boolean =>
  scope === 'INBOUND_SHIPMENT_EXTERNAL';

// ── The detail route's scope param ───────────────────────────────────────────
// A single detail read has to name the shipment's own scope, and the id alone
// can never reveal it: both buckets return `type: INBOUND_SHIPMENT`, and a
// wrong-scope read comes back as RecordNotFound — indistinguishable from a
// missing record (contract → how the scope selector gates each read). So the
// URL carries it: whatever surfaces a shipment knows its scope (a listing
// carries purchaseOrderId; a create knows which mutation it called), and it
// hands that to the detail through the route rather than the detail
// rediscovering it by trying each held scope in turn.
//
// Every link into the detail is built by `inboundShipmentHref`, so the param
// can't be left off, and the detail reads it back with `scopeFromParam` and
// passes it straight to `type` — one request, whichever scope.
const SCOPE_PARAM = 'type';

export const inboundShipmentHref = (
  storeId: string,
  invoiceId: string,
  scope: InboundScope
): string =>
  `/${storeId}/replenishment/inbound-shipment/${invoiceId}?${SCOPE_PARAM}=${scope}`;

// The scope from that param. Anything unrecognised — a hand-typed URL, or a
// bookmark predating the param — reads as the plain scope, so opening a
// PO-linked shipment that way reports the wire's RecordNotFound. That is the
// honest outcome for a link that doesn't say which scope it means; the app's
// own links always say.
export const scopeFromParam = (raw: string | undefined): InboundScope =>
  raw === 'INBOUND_SHIPMENT_EXTERNAL'
    ? 'INBOUND_SHIPMENT_EXTERNAL'
    : 'INBOUND_SHIPMENT';

// Whether the user may write to a shipment in this scope. The mutate
// permissions split the same two disjoint buckets as the query scopes, so the
// shipment's own scope selects which one applies — holding the plain scope's
// mutate grants nothing over a PO-linked shipment, and vice versa. Every edit
// surface is gated on this (rules → editability): without it the server refuses
// the write, and an enabled control would discard the user's input in silence.
export const mutatePermissionFor = (scope: InboundScope): UserPermission =>
  scope === 'INBOUND_SHIPMENT_EXTERNAL'
    ? 'INBOUND_SHIPMENT_EXTERNAL_MUTATE'
    : 'INBOUND_SHIPMENT_MUTATE';

export const canMutateInboundScope = (scope: InboundScope): boolean =>
  hasPermission(mutatePermissionFor(scope));

// Advancing a shipment to Verified takes the scope's own verify permission,
// the same split as the edit permissions (rules → permissions).
export const verifyPermissionFor = (scope: InboundScope): UserPermission =>
  scope === 'INBOUND_SHIPMENT_EXTERNAL'
    ? 'INBOUND_SHIPMENT_EXTERNAL_VERIFY'
    : 'INBOUND_SHIPMENT_VERIFY';

// The three wordings of one scoped reason: the plain one, and the two that
// name a kind of shipment.
interface ScopedReasonKeys<K extends string> {
  plain: K;
  external: K;
  manual: K;
}

// The reason an action in this scope is withheld (ui-standards/validation §
// permission gating), or undefined when the user holds the scope's permission.
// A user without the permission in either scope is told the plain "…inbound
// shipments"; one who holds only the OTHER scope's is told which kind they
// can't act on, because the plain wording would be wrong for someone who can
// act on the other kind (spec/inbound-shipments/rules.md § permissions).
const scopedReasonKey = <K extends string>(
  scope: InboundScope,
  holds: (permission: UserPermission) => boolean,
  permissionFor: (scope: InboundScope) => UserPermission,
  keys: ScopedReasonKeys<K>
): K | undefined => {
  if (holds(permissionFor(scope))) return undefined;
  const other: InboundScope =
    scope === 'INBOUND_SHIPMENT_EXTERNAL'
      ? 'INBOUND_SHIPMENT'
      : 'INBOUND_SHIPMENT_EXTERNAL';
  if (!holds(permissionFor(other))) return keys.plain;
  return scope === 'INBOUND_SHIPMENT_EXTERNAL' ? keys.external : keys.manual;
};

export type InboundEditReasonKey =
  | 'messages.edit-inbound-shipments-not-allowed'
  | 'messages.edit-external-inbound-shipments-not-allowed'
  | 'messages.edit-manual-inbound-shipments-not-allowed';

export const inboundEditReasonKey = (
  scope: InboundScope,
  holds: (permission: UserPermission) => boolean
): InboundEditReasonKey | undefined =>
  scopedReasonKey(scope, holds, mutatePermissionFor, {
    plain: 'messages.edit-inbound-shipments-not-allowed',
    external: 'messages.edit-external-inbound-shipments-not-allowed',
    manual: 'messages.edit-manual-inbound-shipments-not-allowed',
  });

export type InboundVerifyReasonKey =
  | 'messages.verify-inbound-shipments-not-allowed'
  | 'messages.verify-external-inbound-shipments-not-allowed'
  | 'messages.verify-manual-inbound-shipments-not-allowed';

export const inboundVerifyReasonKey = (
  scope: InboundScope,
  holds: (permission: UserPermission) => boolean
): InboundVerifyReasonKey | undefined =>
  scopedReasonKey(scope, holds, verifyPermissionFor, {
    plain: 'messages.verify-inbound-shipments-not-allowed',
    external: 'messages.verify-external-inbound-shipments-not-allowed',
    manual: 'messages.verify-manual-inbound-shipments-not-allowed',
  });

// Reactive: these read hasPermission (scoped to the entered store).
export const inboundEditReason = (scope: InboundScope): string | undefined => {
  const key = inboundEditReasonKey(scope, hasPermission);
  return key === undefined ? undefined : t(key);
};

export const inboundVerifyReason = (
  scope: InboundScope
): string | undefined => {
  const key = inboundVerifyReasonKey(scope, hasPermission);
  return key === undefined ? undefined : t(key);
};

// Passing or rejecting a line is the sign-off, and only purchase-order
// shipments have it (rules → line authorisation).
export const inboundAuthoriseReason = (): string | undefined =>
  hasPermission('INBOUND_SHIPMENT_EXTERNAL_AUTHORISE')
    ? undefined
    : t('messages.authorise-inbound-shipment-lines-not-allowed');
