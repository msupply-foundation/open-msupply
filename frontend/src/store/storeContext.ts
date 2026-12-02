import { createMemo, createRoot, createSignal, type Accessor } from 'solid-js';
import { graphqlFetch } from '../api/graphql';
import { isCentralServer } from '../api/serverInfo';
import {
  StoreContext,
  type StoreContextResult,
} from './storeContext.generated';
import { authUser, type AuthUser } from '../auth/authContext';
import { t } from '../intl';
import { asDispensingScreen } from '../domain/preferences/dispensingScreen';

// Spec (Store Login, Guard 3): store preferences + permissions as global state.
// Callers invoke refetchStoreContext directly — on store entry, and from
// whatever observes a completed sync (kdd/explicit-composition). Failures are
// handled globally and leave the state empty; callers keep showing their
// loading state.

// The loaded context and the store it was FETCHED for, held together in ONE
// signal so they update atomically. Keyed on the REQUEST, not derived from the
// response: storePreferences.id is the store id only when the store has a
// preference row; for a store without one the server answers with a default row
// whose id is "" (find_one_by_id_or_default), so a response-derived check would
// never confirm and the store guard would refetch forever (kdd/state-management
// decision 4). Coupling the id to the result in a single signal is what makes
// the pairing atomic: the store guard's "loaded?" check reads both the id and
// the result, and two separate signals let it observe a half-updated state
// (result set, id not yet) between two writes and fire a redundant second
// fetch. One signal = one write = no half-state.
type LoadedStoreContext = { storeId: string; result: StoreContextResult };
const [loaded, setLoaded] = createSignal<LoadedStoreContext>();

const refetch = async (storeId: string | undefined) => {
  if (!storeId) {
    setLoaded(undefined);
    return;
  }

  // The all-stores permissions are asked for on the central server only
  // (storeContext.graphql); elsewhere hasPermissionInAnyStore reads false.
  // The server's role is known by now: the startup pass (App.tsx) awaits it
  // before login, so no store context is fetched before it lands.
  const result = await graphqlFetch(StoreContext, {
    storeId,
    includeAnyStore: isCentralServer(),
  });
  if (result.kind !== 'success') {
    setLoaded(undefined);
    return;
  }

  setLoaded({ storeId, result: result.data });
};

// The public reads are MEMOS, not plain accessors, and that is load-bearing
// (kdd/state-management decision 5): refetch builds a fresh
// { storeId, result } wrapper on every run — including the post-sync run every
// couple of seconds — so the `loaded` signal notifies even when the fetched
// payload came back reference-identical (graphqlFetch's structural sharing).
// Each memo re-runs then, but its OUTPUT — the inner result reference / the id
// string — is unchanged, so Solid's memo equality stops the propagation right
// here: the preference gates below and every column memo behind them never
// wake. A plain accessor would pass the wrapper churn straight through.
// createRoot gives the module-scope memos an owner (cf.
// createStoreScopedResource).
const { storeContext, currentStoreId } = createRoot(() => {
  // The loaded store context (Guard 3 state): store preferences + permissions.
  // Reactive; undefined until the guard's fetch lands and between store
  // switches.
  const storeContext = createMemo(
    (): StoreContextResult | undefined => loaded()?.result
  );
  // The id of the store the user has currently ENTERED (Guard 3 loaded).
  // Reactive and module-level, so store-scoped global caches
  // (createStoreScopedResource) can depend on it without a component. Set only
  // when the store guard has resolved and authorised the store from the URL
  // and its context fetch succeeded — so it is URL-driven in effect
  // (kdd/url-structure), and never reports a store whose lookups aren't yet
  // valid to fetch. Keyed on the REQUEST (not the response's
  // storePreferences.id, which is "" for a store without a preference row).
  // Undefined between store switches (guard shows its loading state).
  const currentStoreId = createMemo(() => loaded()?.storeId);
  return { storeContext, currentStoreId };
});

// The stocktake display-gate preferences (spec/stocktakes › store-preference
// gates), read from the guard-3 PreferencesNode. Each defaults to `false` while
// the context is still unresolved — the safe default is OFF, so a gated column
// / field never flashes in before the preference is known (mirrors the D7 rule
// for the simplified layout: unresolved ⇒ render the plainer surface).
// Reactive, so a post-sync refetch re-gates the affected surfaces in place.
const stocktakePreferences = () => {
  const prefs = storeContext()?.preferences;
  return {
    manageVaccinesInDoses: prefs?.manageVaccinesInDoses ?? false,
    manageVvmStatusForStock: prefs?.manageVvmStatusForStock ?? false,
    allowTrackingOfStockByDonor: prefs?.allowTrackingOfStockByDonor ?? false,
    blindStocktake: prefs?.blindStocktake ?? false,
  };
};

// The stock vertical's display-gate preferences (spec/stock › store-preference
// gates). A superset of stocktakePreferences: the same three shared gates PLUS
// sortByVvmStatusThenExpiry (the VVM status FIELD shows on S2/S3 when this OR
// manageVvmStatusForStock is on) and the global backdating window (the S4
// adjust-date control appears only when inventoryAdjustmentsEnabled, bounded by
// maxDays). Each defaults OFF/0 while the context is unresolved — the safe
// default is a plainer surface, so a gated field/control never flashes in
// before its preference is known. Reactive, so a post-sync refetch re-gates in
// place. maxDays === 0 means "no maximum" (the server enforces the real bound).
const stockPreferences = () => {
  const prefs = storeContext()?.preferences;
  const backdating = prefs?.backdating;
  return {
    manageVaccinesInDoses: prefs?.manageVaccinesInDoses ?? false,
    manageVvmStatusForStock: prefs?.manageVvmStatusForStock ?? false,
    allowTrackingOfStockByDonor: prefs?.allowTrackingOfStockByDonor ?? false,
    sortByVvmStatusThenExpiry: prefs?.sortByVvmStatusThenExpiry ?? false,
    backdating: {
      inventoryAdjustmentsEnabled:
        backdating?.inventoryAdjustmentsEnabled ?? false,
      maxDays: backdating?.maxDays ?? 0,
    },
  };
};

// The inbound-shipment display/behaviour gate preferences
// (spec/inbound-shipments › store-preference gates). Same safe-default-OFF rule
// as stocktakePreferences: each is `false` (or a zero window) while the context
// is unresolved so a gated column/control never flashes in before the
// preference is known. Reactive — a post-sync refetch re-gates in place.
// `donorTracking`/`vvm`/`vaccinesInDoses` overlap the stocktake gates; the
// inbound-only ones (authorisation, foreign currency, backdating,
// pack-to-one, manual internal-order linking) ride the same guard-3 query.
// `invoiceStatusOptions` empty means UNRESTRICTED (every status offered until
// the real value resolves — the permissive default, as in outbound/
// prescriptions above; spec/inbound-shipments § preference gates).
const inboundShipmentPreferences = () => {
  const prefs = storeContext()?.preferences;
  const store = storeContext()?.storePreferences;
  return {
    invoiceStatusOptions: prefs?.invoiceStatusOptions ?? [],
    manageVaccinesInDoses: prefs?.manageVaccinesInDoses ?? false,
    manageVvmStatusForStock: prefs?.manageVvmStatusForStock ?? false,
    allowTrackingOfStockByDonor: prefs?.allowTrackingOfStockByDonor ?? false,
    externalInboundShipmentLinesMustBeAuthorised:
      prefs?.externalInboundShipmentLinesMustBeAuthorised ?? false,
    promptForBatchAndExpiryOnInboundShipments:
      prefs?.promptForBatchAndExpiryOnInboundShipments ?? false,
    backdatingEnabled: prefs?.backdating?.shipmentsEnabled ?? false,
    backdatingMaxDays: prefs?.backdating?.maxDays ?? 0,
    packToOne: store?.packToOne ?? false,
    issueInForeignCurrency: store?.issueInForeignCurrency ?? false,
    manuallyLinkInternalOrderToInboundShipment:
      store?.manuallyLinkInternalOrderToInboundShipment ?? false,
  };
};

// The outbound-shipment display/behaviour gate preferences
// (spec/outbound-shipments › store-preference gates). Same safe-default-OFF
// rule as the other *Preferences accessors: each is `false`/`0`/empty while the
// context is unresolved so a gated column/field/control never flashes in before
// its preference is known. Reactive — a post-sync refetch re-gates in place.
// The allocation-shaping fields (doses / VVM / donor / sort / expired-issue)
// overlap the prescription gates (both are issue flows); the outbound-only ones
// are the invoice-status option set, the backdating window, and the
// foreign-currency store flag. `invoiceStatusOptions` empty means UNRESTRICTED
// (every status offered) — the permissive default, matched by allowedStatuses
// in the outbound section (mirrors prescriptionPreferences' precedent).
const outboundShipmentPreferences = () => {
  const prefs = storeContext()?.preferences;
  const store = storeContext()?.storePreferences;
  return {
    manageVaccinesInDoses: prefs?.manageVaccinesInDoses ?? false,
    manageVvmStatusForStock: prefs?.manageVvmStatusForStock ?? false,
    sortByVvmStatusThenExpiry: prefs?.sortByVvmStatusThenExpiry ?? false,
    allowTrackingOfStockByDonor: prefs?.allowTrackingOfStockByDonor ?? false,
    expiredStockPreventIssue: prefs?.expiredStockPreventIssue ?? false,
    expiredStockIssueThreshold: prefs?.expiredStockIssueThreshold ?? 0,
    invoiceStatusOptions: prefs?.invoiceStatusOptions ?? [],
    backdating: {
      shipmentsEnabled: prefs?.backdating?.shipmentsEnabled ?? false,
      maxDays: prefs?.backdating?.maxDays ?? 0,
    },
    issueInForeignCurrency: store?.issueInForeignCurrency ?? false,
  };
};

// The patient vertical's configuration gates (spec/patients § configuration
// gates). `omProgramModule` (StorePreferenceNode) gates the program-related
// surfaces — the list's Program-enrolments column/filter and the detail's
// Programs/Encounters/Vaccinations tabs; `genderOptions` (PreferencesNode) is
// the configured subset of genders every gender picker offers. Both default to
// the safe OFF/empty while the context is unresolved so a gated surface never
// flashes in before its preference is known (the same rule as the other
// *Preferences accessors). Reactive — a post-sync refetch re-gates in place.
// The WHOLE-surface dispensary gate (OMS-REG-DIS-01.49) is `isDispensary`
// below.
const patientPreferences = () => {
  const prefs = storeContext()?.preferences;
  const store = storeContext()?.storePreferences;
  return {
    programModule: store?.omProgramModule ?? false,
    genderOptions: prefs?.genderOptions ?? [],
  };
};

// The prescriptions display/affordance gates (spec/prescriptions §
// store-preference gates): the allocation-shaping trio (doses / VVM /
// expired-issue) + the ordering variant, the list's status-options set, and
// the legacy store preference gating the prescribed-quantity field/column.
// Same safe defaults while unresolved as the other *Preferences accessors —
// OFF for gated columns/fields, but `invoiceStatusOptions` empty means
// UNRESTRICTED (every status offered until the real value resolves — the
// permissive default, per OMS-REG-DIS-02.49). Reactive — a
// post-sync refetch re-gates in place.
const prescriptionPreferences = () => {
  const prefs = storeContext()?.preferences;
  const store = storeContext()?.storePreferences;
  return {
    manageVaccinesInDoses: prefs?.manageVaccinesInDoses ?? false,
    manageVvmStatusForStock: prefs?.manageVvmStatusForStock ?? false,
    sortByVvmStatusThenExpiry: prefs?.sortByVvmStatusThenExpiry ?? false,
    expiredStockPreventIssue: prefs?.expiredStockPreventIssue ?? false,
    expiredStockIssueThreshold: prefs?.expiredStockIssueThreshold ?? 0,
    invoiceStatusOptions: prefs?.invoiceStatusOptions ?? [],
    // Unset/unresolved → SHOWN (the permissive default, matching the reference
    // app's `?? true`): the prescribed-quantity field is a data-capture
    // affordance the user expects; an explicit `false` hides it
    // (spec/prescriptions § store-preference gates).
    editPrescribedQuantity: store?.editPrescribedQuantityOnPrescription ?? true,
    // The Simple screen's cards (spec/prescriptions › the Simple screen).
    // Undefined while the store context is unresolved, so the screen can tell
    // "still loading" from "none set up".
    commonMedicines: prefs?.commonMedicines,
    // Which screen dispensing opens on (spec/prescriptions › dispensing
    // preferences). Undefined while unresolved, so dispensing waits rather
    // than opening the wrong screen and then moving.
    dispensingScreen: prefs
      ? asDispensingScreen(prefs.dispensingScreen)
      : undefined,
    useUnnamedPatient: prefs?.useUnnamedPatient ?? false,
    startWithUnnamedPatient: prefs?.startWithUnnamedPatient ?? false,
    askForPatientType: prefs?.askForPatientType ?? false,
  };
};

// The bottom bar's store colour (spec/chrome § bottom bar): the store's
// custom-colour preference, raw as stored — the shell derives contrast text
// and ignores an unparseable value (AppShell's footerColourStyle). Empty
// while unresolved, so the bar shows its default until the preference is
// known. Reactive — the store editor's preferences save refetches this
// context, so a saved colour applies without a reload.
const storeCustomColour = (): string =>
  storeContext()?.preferences?.storeCustomColour ?? '';

// The wire's own store-mode vocabulary, read off the generated fragment rather
// than restated (kdd/type-safety), so a mode added to the schema lands here.
type StoreMode = AuthUser['stores']['nodes'][number]['storeMode'];

// The MODE of the store the user has currently entered, as the wire's own
// `storeMode` value ('STORE' / 'DISPENSARY') — kept in the generated vocabulary
// rather than remapped to a parallel one (kdd/type-safety). Read off the
// me/login response's store list (UserStoreNode.storeMode), the same place
// `currentStoreName` reads, so it costs no query. Undefined while the store is
// unresolved — every caller must treat that as "mode not yet known", never as a
// mode. Reactive — reads authUser + currentStoreId.
//
// A MEMO, for the same reason as the two above, and here it is the plugin slot
// boundary that makes it load-bearing: `slotContext` (src/plugins/slotContext)
// is read inside PluginSlot's one memo, whose array identity is what keeps
// mounted contributions alive. A plain accessor would put the whole `me`
// payload in that memo's dependency set, so any genuine change to it — a store
// renamed or added centrally, isDisabled flipped, the user's own name or
// timeout changed — would rebuild the array and remount every contribution,
// losing typed input and re-running their fetches. The memo's output is a
// string, so an unchanged mode stops the propagation dead.
//
// Created on FIRST READ rather than in the createRoot above, and that is
// deliberate: this is the only module-level derivation here that reads
// authContext, which imports this module back (refetchStoreContext — and again
// via api/graphql's deliberate cycle). createMemo computes eagerly, so building
// it at module init would call authUser() while authContext's own `const`
// bindings are still in their temporal dead zone whenever authContext is the
// side the bundler evaluates first. Deferring creation to the first read puts
// that call after both modules have finished evaluating, whatever the order.
let storeModeMemo: Accessor<StoreMode | undefined> | undefined;
const currentStoreMode = (): StoreMode | undefined => {
  storeModeMemo ??= createRoot(() => {
    const memo = createMemo(() => {
      const storeId = currentStoreId();
      return authUser()?.stores.nodes.find(s => s.id === storeId)?.storeMode;
    });
    return memo;
  });
  return storeModeMemo();
};

// The entered store's dispensary gate (spec/patients § configuration gates ›
// OMS-REG-DIS-01.49). Dispensary mode gates the WHOLE patient surface — the
// Dispensary nav group (ShellLayout) and its routes (the patients section's
// route guard). The store's mode rides the me/login response's store list
// (UserStoreNode.storeMode), so it is known before any store is entered; the
// entered store is the one `currentStoreId` names. Every gated surface renders
// under StoreGuardLayout, which withholds its children until the context has
// loaded, so callers read a settled value. Safe default OFF (not dispensary)
// while the store is unresolved, so the patient surface never shows for a
// non-dispensary store. Reactive — reads authUser + currentStoreId.
const isDispensary = (): boolean => currentStoreMode() === 'DISPENSARY';

// Whether the entered store has the vaccine (cold-chain) module enabled
// (StorePreferenceNode.vaccineModule). Gates the cold-chain DESTINATIONS — the
// menu's Cold chain section and the palette's cold-chain entries (spec/keyboard
// OMS-REG-KBD-01.5–.7) — which is the legitimate kind of module gate: it gates
// the place there is to go to, not a generic action (KB-R2). Same
// safe-default-OFF rule as the other gates, so a gated destination never
// flashes in before the preference is known. Reactive — a post-sync refetch
// re-gates in place.
const hasVaccineModule = (): boolean =>
  storeContext()?.storePreferences?.vaccineModule ?? false;

// Whether the entered store has the program module enabled
// (StorePreferenceNode.omProgramModule). Gates the R&R Forms and Encounters
// DESTINATIONS (spec/navigation › registry) the same way hasVaccineModule
// gates cold chain — the destination kind of module gate KB-R2 sanctions.
// patientPreferences reads the same field for the patient detail's program
// surfaces; this accessor is the nav's. Safe default OFF while unresolved.
const hasProgramModule = (): boolean =>
  storeContext()?.storePreferences?.omProgramModule ?? false;

// The NAME of the store the user has currently entered — the prefix source for
// a generated patient code (spec/patients § generating a code). Read off the
// me/login response's store list, the same place `isDispensary` reads
// storeMode, so it costs no query. Empty string while the store is unresolved;
// the one caller treats that as "cannot generate yet".
const currentStoreName = (): string => {
  const storeId = currentStoreId();
  return authUser()?.stores.nodes.find(s => s.id === storeId)?.name ?? '';
};

// The CODE of the store the user has entered, the store part of an
// identifier a plugin generates (SlotContext.storeCode). Read off the same
// store list as currentStoreName; undefined while the store is unresolved, so
// a caller never builds an identifier from a guess.
//
// Memoised, and created on first read, for currentStoreMode's reasons: every
// slot region reads it through slotContext, and must depend on the code
// rather than on the whole `me` payload, or a store renamed centrally would
// rebuild the regions and remount their contributions.
let storeCodeMemo: Accessor<string | undefined> | undefined;
const currentStoreCode = (): string | undefined => {
  storeCodeMemo ??= createRoot(() => {
    const memo = createMemo(() => {
      const storeId = currentStoreId();
      return authUser()?.stores.nodes.find(s => s.id === storeId)?.code;
    });
    return memo;
  });
  return storeCodeMemo();
};

// Whether the approval state is part of the purchase-order ladder
// (spec/purchase-orders rules § the status lifecycle).
const purchaseOrderPreferences = () => {
  const prefs = storeContext()?.preferences;
  return {
    authorisePurchaseOrder: prefs?.authorisePurchaseOrder ?? false,
  };
};

// A server UserPermission name as it arrives in the store-context query
// (SCREAMING_CASE — e.g. "EDIT_CENTRAL_DATA"), narrowed to the enum the codegen
// generated so callers can't typo a permission. Reading the union off the
// generated result keeps this in lock-step with the schema (kdd/type-safety).
type UserPermission = NonNullable<
  StoreContextResult['me'] & { __typename: 'UserNode' }
>['permissions']['nodes'][number]['permissions'][number];

// Whether the current user holds a permission in the entered store. Reactive
// (reads storeContext), so gates re-evaluate when the context loads or the
// store changes. The permissions query is already scoped to the entered store
// (storeContext.graphql passes $storeId), so any node's list applies — we flat-
// check across nodes rather than matching storeId again. Empty/undefined
// context → false (nothing to grant).
const hasPermission = (permission: UserPermission): boolean => {
  const me = storeContext()?.me;
  if (!me || me.__typename !== 'UserNode') return false;
  return me.permissions.nodes.some(node =>
    node.permissions.includes(permission)
  );
};

// Whether the current user holds a permission in ANY of their stores. Some
// writes to central data are checked by the server with no store, against the
// permissions from all the user's stores together (a rule needing two
// permissions is met even when they come from different stores). A gate on
// one of those writes reads this, not hasPermission, so it doesn't block a
// user the server would let through. Reactive, like hasPermission.
const hasPermissionInAnyStore = (permission: UserPermission): boolean => {
  const me = storeContext()?.me;
  if (!me || me.__typename !== 'UserNode') return false;
  return (me.permissionsInAnyStore?.nodes ?? []).some(node =>
    node.permissions.includes(permission)
  );
};

/** Which store's permissions the server checks a write against: the entered
 *  one, or all the user's stores (it passes no store). */
type PermissionScope = 'entered-store' | 'any-store';

const holdsIn = (
  scope: PermissionScope
): ((permission: UserPermission) => boolean) =>
  scope === 'any-store' ? hasPermissionInAnyStore : hasPermission;

/**
 * Why the user can't write central data, or undefined when they can: the
 * standing-capability mirror the central screens share (ui-standards ›
 * validation § permission gating). A screen puts it on each write action as
 * its `disabledReason`, so the action stays on screen, disabled, with this
 * reason beside it, rather than being refused after the click.
 *
 * Used by Manage › Activities (campaigns), Manage › Demographics,
 * Programs › Immunizations and the tables' Save as default for all stores.
 * Pass the scope the server checks that write in (`any-store` where it
 * passes no store). The server stays the real guard.
 */
const centralDataEditReason = (scope: PermissionScope): string | undefined =>
  holdsIn(scope)('EDIT_CENTRAL_DATA')
    ? undefined
    : t('messages.edit-central-data-not-allowed');

export {
  storeContext,
  refetch as refetchStoreContext,
  currentStoreId,
  currentStoreName,
  currentStoreCode,
  currentStoreMode,
  stocktakePreferences,
  stockPreferences,
  inboundShipmentPreferences,
  outboundShipmentPreferences,
  patientPreferences,
  prescriptionPreferences,
  isDispensary,
  storeCustomColour,
  hasVaccineModule,
  hasProgramModule,
  purchaseOrderPreferences,
  hasPermission,
  hasPermissionInAnyStore,
  holdsIn,
  centralDataEditReason,
};
export type { UserPermission, StoreMode, PermissionScope };
