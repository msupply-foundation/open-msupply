// Pure logic for the store editor (spec/settings/rules.md § The store editor,
// ui-surface § S5): the property draft, the GPS block's formatting/distance
// maths, and the editability derivations. No Solid, no fetching — the modal
// composes these.

import { POPULATION_SERVED_KEY } from '../configuration/forecastingKeys';
import { sameFetchedValue } from '@/typeHelpers';
import type { NamePropertiesResult } from '../configuration/nameProperties.generated';
import type {
  StorePreferencesResult,
  UpsertStorePreferencesVariables,
} from './storeEditor.generated';
import {
  asDispensingScreen,
  groupCatalogue,
  PREFERENCE_GROUPS,
  type CatalogueGroup,
  type DispensingScreen,
  type PreferenceGroupDef,
  type PreferenceGroupLabelKey,
} from '@/domain/preferences';

/** One property definition as the nameProperties catalogue serves it. */
export type PropertyDefinition =
  NamePropertiesResult['nameProperties']['nodes'][number];

/*
 * The facility's recorded property set: ONE document, keyed by property key
 * (contract § The store editor — a save replaces the whole thing, so an
 * implementation must round-trip every key it read, including keys no
 * definition covers). Values are `unknown` because the column is an opaque
 * pass-through server-side: anything can be in there, and what isn't ours to
 * understand is still ours to preserve.
 */
export type PropertyDraft = Record<string, unknown>;

/** The GPS pair — property values, never listed as property fields. */
export const LATITUDE_KEY = 'latitude';
export const LONGITUDE_KEY = 'longitude';

/*
 * Parse the stored document. The server fabricates "{}" for a facility whose
 * properties were never set, and never validates what it stores — a non-JSON
 * or non-object blob is possible, and reads as "nothing recorded" rather than
 * blowing up the editor.
 */
export const parseProperties = (
  json: string | null | undefined
): PropertyDraft => {
  if (!json) return {};
  try {
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as PropertyDraft)
      : {};
  } catch {
    return {};
  }
};

/*
 * Stage one edit. A cleared field records `null` rather than dropping the key
 * (the reference client's `v ?? null`): an explicit null is what the wire
 * carries for "no value", and dropping keys is how a document silently loses
 * data.
 */
export const setProperty = (
  draft: PropertyDraft,
  key: string,
  value: string | number | boolean | null | undefined
): PropertyDraft => ({ ...draft, [key]: value ?? null });

/** The complete document, as the mutation's `properties` string. */
export const serialiseProperties = (draft: PropertyDraft): string =>
  JSON.stringify(draft);

/*
 * The fields the Properties panel renders: every definition except the
 * latitude/longitude pair (the GPS block owns those), ordered by the
 * definition's own display name.
 */
export const propertyFields = (
  definitions: PropertyDefinition[]
): PropertyDefinition[] =>
  definitions
    .filter(
      d => d.property.key !== LATITUDE_KEY && d.property.key !== LONGITUDE_KEY
    )
    .toSorted((a, b) => a.property.name.localeCompare(b.property.name));

/*
 * The properties offered for a store, here, on Configure › Store › General and
 * in its import. Population served is left out of Independent open mSupply:
 * only population-based forecasting reads it, which needs vaccine courses, and
 * so programs. On a central that shares its data with legacy mSupply it stays.
 * Supply interval and buffer stock are initialised with it, but stay
 * everywhere: they set the default target months of any general internal
 * order. The hidden property is still in the store's properties document, so a
 * save keeps its value.
 */
export const shownPropertyFields = (
  fields: readonly PropertyDefinition[],
  independent: boolean
): PropertyDefinition[] =>
  independent
    ? fields.filter(field => field.property.key !== POPULATION_SERVED_KEY)
    : [...fields];

/*
 * A definition's allowed values: ONE comma-separated string on the wire, split
 * client-side. (The same split as Configuration's supply-level editor, kept
 * local rather than imported so this lazily-loaded chunk doesn't drag in the
 * seed-data module.)
 */
export const allowedValues = (allowed: string | null | undefined): string[] =>
  (allowed ?? '')
    .split(',')
    .map(v => v.trim())
    .filter(v => v !== '');

/*
 * Whether ONE definition is editable in this session. Two independent gates
 * (rules § The store editor): the store-properties permission — without it the
 * whole panel is read-only — and, away from the central server, the
 * definition's own remote-editable marking (a UI courtesy; the server honours
 * the write from anywhere).
 */
export const isDefinitionEditable = (
  definition: PropertyDefinition,
  session: { canMutate: boolean; isCentralServer: boolean }
): boolean =>
  session.canMutate && (session.isCentralServer || definition.remoteEditable);

/*
 * Whether the session can edit ANYTHING in the editor — the Save gate (D79:
 * a Save that can only no-op or fail is a blocked affordance). Latitude and
 * longitude count: they are property values too, so an otherwise read-only
 * session that can still stage a live location has something to save. With no
 * definitions at all there is nothing to edit and nothing to save.
 */
export const canEditAnything = (
  definitions: PropertyDefinition[],
  session: { canMutate: boolean; isCentralServer: boolean }
): boolean => definitions.some(d => isDefinitionEditable(d, session));

/*
 * A coordinate read out of the draft. The document is opaque, so a number that
 * came back as a string still reads as a number; anything else is 0 — which is
 * also what "never recorded" looks like (rules § GPS coordinates: 0,0 and
 * unrecorded are indistinguishable, and render as such).
 */
export const coordinate = (draft: PropertyDraft, key: string): number => {
  const value = draft[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
};

/** Whether coordinates are recorded at all — exactly 0,0 counts as not. */
export const hasCoordinates = (latitude: number, longitude: number): boolean =>
  latitude !== 0 || longitude !== 0;

/** Six decimal places (~0.1 m) — a captured position's kept precision. */
export const roundCoordinate = (value: number): number =>
  Number.parseFloat(value.toFixed(6));

/*
 * Where "Show on map" goes. A link out of the app rather than a map drawn in
 * it, because the app may load nothing from another host (the server's content
 * security policy) and many sites are offline. Opening it is the user's choice,
 * and only then does the position leave the app.
 *
 *  - On Android, a `geo:` link, which Android hands to the user's default maps
 *    app (the shell passes any address it doesn't serve to Android as "view
 *    this"). `q` is what drops a pin there; the bare `geo:lat,lon` only centres.
 *  - Elsewhere, OpenStreetMap in a browser tab: `geo:` does nothing in a
 *    desktop browser or the Windows app.
 */
export const mapUrl = (
  latitude: number,
  longitude: number,
  android: boolean
): string =>
  android
    ? `geo:${latitude},${longitude}?q=${latitude},${longitude}`
    : `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;

/*
 * The i18n key for a browser geolocation failure. The numeric codes are the
 * GeolocationPositionError constants (1 PERMISSION_DENIED, 2
 * POSITION_UNAVAILABLE, 3 TIMEOUT); anything else is the unknown case.
 *
 * Each message says what to do next. The device's location toggle being off
 * doesn't have a code of its own: Chrome on an Android tablet reports it as
 * PERMISSION_DENIED ("User denied Geolocation", seen on an SM-X200), and
 * other engines as POSITION_UNAVAILABLE. So both messages ask for location to
 * be turned on as well as allowed.
 *
 * A page served over plain http from anywhere but localhost is not a secure
 * context, and the browser refuses it location outright, as PERMISSION_DENIED
 * ("Only secure origins are allowed"), whatever the device allows. That's the
 * server connection to fix, not a device setting, so it gets its own message.
 */
export const geolocationErrorKey = (
  code: number,
  isSecureContext: boolean
):
  | 'error.location-needs-https'
  | 'error.location-permission-denied'
  | 'error.location-unavailable'
  | 'error.timeout'
  | 'error.unknown-geolocation-error' => {
  switch (code) {
    case 1:
      return isSecureContext
        ? 'error.location-permission-denied'
        : 'error.location-needs-https';
    case 2:
      return 'error.location-unavailable';
    case 3:
      return 'error.timeout';
    default:
      return 'error.unknown-geolocation-error';
  }
};

// ---------------------------------------------------------------------------
// The Preferences tab (rules § The store editor › Preferences, ui-surface § S5)

/** One preference as `preferenceDescriptions` serves it — the served order IS
 *  the display order (contract § The store editor). */
export type StorePreference =
  StorePreferencesResult['preferenceDescriptions'][number];

export type UpsertPreferencesInput = UpsertStorePreferencesVariables['input'];

/*
 * Staged preference edits, keyed by preference key — staged values ONLY (the
 * write is per-preference, unlike the properties document, so an untouched
 * preference never rides along). Values are `unknown` for the same reason the
 * served `value` is: the wire declares its own type loss, so every read is
 * defensive rather than cast.
 */
export type PreferenceDraft = Record<string, unknown>;

/*
 * Whether a store may decline this preference's global value — the served
 * `storeOverride` block is the marker, and nothing else in the catalogue
 * carries one (contract § The store editor).
 */
export const isOverridable = (preference: StorePreference): boolean =>
  preference.storeOverride != null;

/*
 * What the STORE records for a preference, which is not always the value it
 * shows: an overridable preference records `null` — "follow the global value"
 * — until the store pins its own. That distinction is the whole point of the
 * three-way control: a store following a global `false` and a store pinned to
 * `false` show the same value and behave differently the next time the global
 * value changes (rules § The store editor › Preferences).
 */
export const storedSelection = (preference: StorePreference): unknown =>
  preference.storeOverride && !preference.storeOverride.isOverridden
    ? null
    : preference.value;

/** What a control holds: the staged edit, else what the store records. `null`
 *  from an overridable preference means "following global". */
export const preferenceValue = (
  preference: StorePreference,
  draft: PreferenceDraft
): unknown =>
  preference.key in draft ? draft[preference.key] : storedSelection(preference);

/*
 * Stage one edit. An edit back to what the store already records DROPS the
 * key instead of staging it: the save writes exactly the keys the draft
 * carries, so a toggle flicked on and then off again would otherwise write a
 * row — and for an overridable preference that row pins the store to the
 * global value it was merely following, silently opting it out of every later
 * global change.
 */
export const stagePreference = (
  draft: PreferenceDraft,
  preference: StorePreference,
  value: unknown
): PreferenceDraft => {
  if (sameFetchedValue(value, storedSelection(preference))) {
    const { [preference.key]: _unstaged, ...rest } = draft;
    return rest;
  }
  return { ...draft, [preference.key]: value };
};

/*
 * The three choices an overridable preference offers, as the select's own
 * values: follow the global value, or pin this store to one. `global` is what
 * removes a row that already exists — the only way back (rules § The store
 * editor › Preferences).
 */
export type OverrideChoice = 'global' | 'on' | 'off';

export const overrideChoice = (selection: unknown): OverrideChoice =>
  selection == null ? 'global' : asBool(selection) ? 'on' : 'off';

/** The select hands back a raw string; anything that isn't a pinned value
 *  means "follow global", so the mapping is total and needs no cast. */
export const overrideSelection = (choice: string): boolean | null =>
  choice === 'on' ? true : choice === 'off' ? false : null;

export const overrideGlobalValue = (preference: StorePreference): boolean =>
  asBool(preference.storeOverride?.globalValue);

/*
 * The dispensing screen's three choices (rules › The store editor ›
 * Preferences): follow the global value, or pin this store to Standard or
 * Simple. Its two values are words, not on/off, so it has its own mapping.
 */
export type DispensingScreenChoice = 'global' | DispensingScreen;

export const dispensingScreenChoice = (
  selection: unknown
): DispensingScreenChoice =>
  selection == null ? 'global' : asDispensingScreen(selection);

/** The select's raw string back as what the store records: a pinned screen,
 *  or null to follow global. Total, so it needs no cast. */
export const dispensingScreenSelection = (
  choice: string
): DispensingScreen | null =>
  choice === 'SIMPLE' || choice === 'STANDARD' ? choice : null;

// Defensive readers from the untyped value — a wrong-typed value reads as the
// kind's zero, which is also what the server fabricates for "unset".
export const asBool = (value: unknown): boolean => value === true;
export const asNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
export const asColour = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/** The three parts of the recent-stocktake warning composite. */
export interface WarnStocktakeParts {
  enabled: boolean;
  maxAge: number;
  minItems: number;
}
export const asWarnParts = (value: unknown): WarnStocktakeParts => {
  const parts =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    enabled: asBool(parts.enabled),
    maxAge: asNumber(parts.maxAge),
    minItems: asNumber(parts.minItems),
  };
};

/** One offered invoice status — the generated input's own member type. */
export type InvoiceStatusOption = NonNullable<
  UpsertPreferencesInput['invoiceStatusOptions']
>[number]['value'][number];

/*
 * The offered statuses, in the canonical (default-set) order. Two labelled
 * groups over ONE stored set; the bookends are offered but immutable
 * (ui-surface § S5 row 22). CANCELLED exists on the wire but is never offered
 * — as the reference app.
 */
export const OUTBOUND_STATUS_OPTIONS = [
  'NEW',
  'ALLOCATED',
  'PICKED',
  'SHIPPED',
] as const satisfies readonly InvoiceStatusOption[];
export const INBOUND_STATUS_OPTIONS = [
  'NEW',
  'DELIVERED',
  'RECEIVED',
  'VERIFIED',
] as const satisfies readonly InvoiceStatusOption[];
export const IMMUTABLE_INVOICE_STATUSES: readonly InvoiceStatusOption[] = [
  'NEW',
  'SHIPPED',
  'VERIFIED',
];
const ALL_INVOICE_STATUS_OPTIONS = [
  'NEW',
  'ALLOCATED',
  'PICKED',
  'SHIPPED',
  'RECEIVED',
  'DELIVERED',
  'VERIFIED',
] as const satisfies readonly InvoiceStatusOption[];

export const asStatusList = (value: unknown): InvoiceStatusOption[] =>
  Array.isArray(value)
    ? ALL_INVOICE_STATUS_OPTIONS.filter(status => value.includes(status))
    : [];

/*
 * Apply one checkbox toggle to the stored set, keeping canonical order.
 * Returns null when the edit must be refused: unchecking the LAST selected of
 * Delivered/Received (OMS-REG-SET-05.38) — the app's guard, the server accepts
 * any set (contract wire trap). Only that specific uncheck refuses, so a set
 * already violating the rule (written by another client) doesn't block
 * unrelated edits.
 */
export const toggleInvoiceStatus = (
  current: readonly InvoiceStatusOption[],
  status: InvoiceStatusOption,
  checked: boolean
): InvoiceStatusOption[] | null => {
  const next = ALL_INVOICE_STATUS_OPTIONS.filter(option =>
    option === status ? checked : current.includes(option)
  );
  if (
    !checked &&
    (status === 'DELIVERED' || status === 'RECEIVED') &&
    !next.includes('DELIVERED') &&
    !next.includes('RECEIVED')
  ) {
    return null;
  }
  return next;
};

// ---------------------------------------------------------------------------
// Grouping (rules § The store editor › Preferences) — the shared catalogue
// helpers (@/domain/preferences) with this tab's own map of which key sits in
// which group.

export type StorePreferenceGroup = CatalogueGroup<
  StorePreference,
  PreferenceGroupLabelKey
>;

/* Which group a preference belongs to; anything unlisted is ungrouped. The
 * purchase-order preferences travel together, in the same Procurement group
 * the global preferences page shows. */
const GROUP_OF: Partial<
  Record<StorePreference['key'], PreferenceGroupDef<PreferenceGroupLabelKey>>
> = {
  authorisePurchaseOrder: PREFERENCE_GROUPS.procurement,
  externalInboundShipmentLinesMustBeAuthorised: PREFERENCE_GROUPS.procurement,
  dispensingScreen: PREFERENCE_GROUPS.dispensing,
  useUnnamedPatient: PREFERENCE_GROUPS.dispensing,
  startWithUnnamedPatient: PREFERENCE_GROUPS.dispensing,
  askForPatientType: PREFERENCE_GROUPS.dispensing,
};

/** The served catalogue split into the ungrouped rows and the Procurement and
 *  Dispensing groups, all in served order (SET-05.61, SET-05.78). */
export const groupStorePreferences = (preferences: StorePreference[]) =>
  groupCatalogue(preferences, GROUP_OF);

/** The filter (SET-05.35): ungrouped rows match on their own label; a group
 *  stays whole while its label or any member matches (SET-05.61). */
export {
  filterCatalogue as filterStoreCatalogue,
  matchesPreferenceFilter,
} from '@/domain/preferences';

/*
 * Preferences are editable only on the central server by a session holding the
 * central-data permission (rules § The store editor › Preferences) — the same
 * two facts the server enforces (central-server root gate + EDIT_CENTRAL_DATA),
 * mirrored as a UI gate.
 */
export const canEditPreferences = (session: {
  canEditCentralData: boolean;
  isCentralServer: boolean;
}): boolean => session.canEditCentralData && session.isCentralServer;

/** The generated input's store-scoped keys (its `{ storeId, value }`-array
 *  members) whose entry value has the given type. */
type PreferenceKeyOf<V> = {
  [K in keyof UpsertPreferencesInput]-?: NonNullable<
    UpsertPreferencesInput[K]
  > extends Array<{ storeId: string; value: V }>
    ? K
    : never;
}[keyof UpsertPreferencesInput];

/** Every store-scoped key of the generated input: a store's own value
 *  (`{ storeId, value }`), and a store's override of a global value, whose
 *  `value` is optional (null clears it), so PreferenceKeyOf never matches it. */
type StoreScopedKey = {
  [K in keyof UpsertPreferencesInput]-?: NonNullable<
    UpsertPreferencesInput[K]
  > extends Array<{ storeId: string; value?: unknown }>
    ? K
    : never;
}[keyof UpsertPreferencesInput];

/** The preference a `…StoreOverride` field overrides, by its served key. */
type OverriddenKey<K> = K extends `${infer Key}StoreOverride` ? Key : never;

/** The on/off preferences a store may override, by their served keys. */
type BoolOverriddenKey = {
  [K in StoreScopedKey]-?: NonNullable<
    UpsertPreferencesInput[K]
  > extends Array<{
    value?: boolean | null;
  }>
    ? OverriddenKey<K>
    : never;
}[StoreScopedKey];

/*
 * The uniform preferences, one key list per coercion — each key written once,
 * with `satisfies` refusing any key whose generated wire type isn't a
 * boolean/number entry array. Twenty identical branches is the "genuinely
 * large, uniform surface" kdd/explicit-composition's re-open clause accepts a
 * flat key list for; the three composites keep explicit branches below.
 */
const BOOL_PREFERENCE_KEYS = [
  'showIndicativePriceInRequisitions',
  'blindStocktake',
  'orderInPacks',
  'sortByVvmStatusThenExpiry',
  'useSimplifiedMobileUi',
  'disableManualReturns',
  'requisitionAutoFinalise',
  'inboundShipmentAutoVerify',
  'manageVvmStatusForStock',
  'manageVaccinesInDoses',
  'canCreateInternalOrderFromARequisition',
  'selectDestinationStoreForAnInternalOrder',
  'externalInboundShipmentLinesMustBeAuthorised',
  'doNotPrintPlaceholderLineLabels',
  'canChangeTargetMonthsOfStock',
  'showActivityInInternalOrders',
  'showForecastingInInternalOrders',
  'promptForBatchAndExpiryOnInboundShipments',
  'canConfirmOwnTender',
] as const satisfies readonly PreferenceKeyOf<boolean>[];
const NUMBER_PREFERENCE_KEYS = [
  'numberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts',
  'numberOfMonthsThresholdToShowLowStockAlertsForProducts',
  'numberOfMonthsThresholdToShowOverStockAlertsForProducts',
  'firstThresholdForExpiringItems',
  'secondThresholdForExpiringItems',
] as const satisfies readonly PreferenceKeyOf<number>[];

/** Every store preference this editor saves, by its served key: what the
 *  Configure › Store pages must each place on a card (#3326). */
export const SAVED_STORE_PREFERENCE_KEYS = [
  ...BOOL_PREFERENCE_KEYS,
  ...NUMBER_PREFERENCE_KEYS,
  'storeCustomColour',
  'warnWhenMissingRecentStocktake',
  'invoiceStatusOptions',
  'authorisePurchaseOrder',
  'dispensingScreen',
  'useUnnamedPatient',
  'startWithUnnamedPatient',
  'askForPatientType',
] as const satisfies readonly StorePreference['key'][];

/** The key a store-scoped input field is served under: a `…StoreOverride`
 *  field is served as the preference it overrides. */
type ServedKey<K> = K extends `${infer Key}StoreOverride` ? Key : K;

/** Fails to compile while a preference the save can write is missing from
 *  SAVED_STORE_PREFERENCE_KEYS, so a new one can't miss the Store pages. */
export type EverySavedKeyListed<
  Missing extends never = Exclude<
    ServedKey<StoreScopedKey>,
    (typeof SAVED_STORE_PREFERENCE_KEYS)[number]
  >,
> = Missing;

/**
 * Compile-time exhaustiveness net: `pnpm codegen` flows a new server store
 * preference into the generated input, and the panel then renders it a live
 * control — so a key missing from buildPreferencesInput would mean the save
 * reports success while silently dropping that edit. This alias fails to
 * compile (the default doesn't satisfy `never`) until the new key joins a
 * list above or gets a composite branch below.
 */
export type EveryStorePreferenceHandled<
  Unhandled extends never = Exclude<
    StoreScopedKey,
    | (typeof BOOL_PREFERENCE_KEYS)[number]
    | (typeof NUMBER_PREFERENCE_KEYS)[number]
    | 'storeCustomColour'
    | 'warnWhenMissingRecentStocktake'
    | 'invoiceStatusOptions'
    | 'authorisePurchaseOrderStoreOverride'
    | 'dispensingScreenStoreOverride'
    | 'useUnnamedPatientStoreOverride'
    | 'startWithUnnamedPatientStoreOverride'
    | 'askForPatientTypeStoreOverride'
  >,
> = Unhandled;

/*
 * The staged edits as the mutation input — one `{ storeId, value }` array per
 * staged preference, every entry naming the EDITED store (the server honours
 * the ids inside the payload, not the auth-checked one — contract wire trap).
 * Undefined when nothing is staged, so the save can skip the call.
 */
export const buildPreferencesInput = (
  draft: PreferenceDraft,
  storeId: string
): UpsertPreferencesInput | undefined => {
  const input: UpsertPreferencesInput = {};
  for (const key of BOOL_PREFERENCE_KEYS)
    if (key in draft) input[key] = [{ storeId, value: asBool(draft[key]) }];
  for (const key of NUMBER_PREFERENCE_KEYS)
    if (key in draft) input[key] = [{ storeId, value: asNumber(draft[key]) }];
  if ('storeCustomColour' in draft)
    input.storeCustomColour = [
      { storeId, value: asColour(draft.storeCustomColour) },
    ];
  if ('warnWhenMissingRecentStocktake' in draft)
    input.warnWhenMissingRecentStocktake = [
      { storeId, value: asWarnParts(draft.warnWhenMissingRecentStocktake) },
    ];
  if ('invoiceStatusOptions' in draft)
    input.invoiceStatusOptions = [
      { storeId, value: asStatusList(draft.invoiceStatusOptions) },
    ];
  // The global preferences a store may override (rules § The store editor
  // › Preferences): served under their own keys, written through the
  // override fields so the global values are left alone. A null value CLEARS
  // the store's row, handing the store back to the global value.
  const boolOverride = (key: BoolOverriddenKey) => [
    { storeId, value: draft[key] === null ? null : asBool(draft[key]) },
  ];
  if ('authorisePurchaseOrder' in draft)
    input.authorisePurchaseOrderStoreOverride = boolOverride(
      'authorisePurchaseOrder'
    );
  if ('useUnnamedPatient' in draft)
    input.useUnnamedPatientStoreOverride = boolOverride('useUnnamedPatient');
  if ('startWithUnnamedPatient' in draft)
    input.startWithUnnamedPatientStoreOverride = boolOverride(
      'startWithUnnamedPatient'
    );
  if ('askForPatientType' in draft)
    input.askForPatientTypeStoreOverride = boolOverride('askForPatientType');
  if ('dispensingScreen' in draft)
    input.dispensingScreenStoreOverride = [
      {
        storeId,
        value:
          draft.dispensingScreen === null
            ? null
            : asDispensingScreen(draft.dispensingScreen),
      },
    ];

  return Object.keys(input).length > 0 ? input : undefined;
};

/*
 * The whole preferences-save variables. The two store ids are deliberately
 * different: the top-level `storeId` is the SIGNED-IN store, the one the
 * server checks EDIT_CENTRAL_DATA against; the edited store rides only inside
 * the payload. From the facility register the edited store is usually one the
 * administrator can't sign in to, so authorising against it is refused (#1442).
 */
export const buildPreferencesVariables = (
  draft: PreferenceDraft,
  signedInStoreId: string,
  editedStoreId: string
): UpsertStorePreferencesVariables | undefined => {
  const input = buildPreferencesInput(draft, editedStoreId);
  return input && { storeId: signedInStoreId, input };
};
