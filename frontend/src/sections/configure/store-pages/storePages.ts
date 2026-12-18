import type { LocaleKey } from '@/intl';
import { forecastingKeys } from '@/sections/settings/configuration/propertySets';
import type {
  PropertyDefinition,
  StorePreference,
} from '@/sections/settings/store-editor/storeEditorLogic';

/*
 * Configure › Store › one store's pages (#3326): which of the store's
 * preferences sit on which page and card, as the Settings prototype groups
 * them (its settingsCatalogue.ts, Phase 1 view). Pure, so it is pinned by
 * tests (storePages.test.ts): every store preference the store editor can save
 * is on exactly one card, so a new one can't go missing from these pages.
 *
 * The 17 legacy store preferences (store-records/PreferenceCards.tsx) and the
 * store's properties have cards of their own; these are the store
 * preferences open mSupply owns (server PrefKey, prefType STORE).
 */

export type StorePreferenceKey = StorePreference['key'];

export interface StorePreferenceCardLayout {
  titleKey: LocaleKey;
  /** `store-preferences-<id>-card`: the card's test id. */
  id: string;
  keys: readonly StorePreferenceKey[];
}

export const GENERAL_PREFERENCE_CARDS: readonly StorePreferenceCardLayout[] = [
  {
    titleKey: 'configure.store.card.appearance',
    id: 'appearance',
    keys: ['storeCustomColour', 'useSimplifiedMobileUi'],
  },
];

export const STOCK_PREFERENCE_CARDS: readonly StorePreferenceCardLayout[] = [
  {
    titleKey: 'configure.store.card.vaccines',
    id: 'vaccines',
    keys: [
      'manageVaccinesInDoses',
      'manageVvmStatusForStock',
      'sortByVvmStatusThenExpiry',
    ],
  },
  {
    titleKey: 'configure.store.card.expiry-alerts',
    id: 'expiry-alerts',
    keys: [
      'firstThresholdForExpiringItems',
      'secondThresholdForExpiringItems',
      'numberOfMonthsThresholdToShowLowStockAlertsForProducts',
      'numberOfMonthsThresholdToShowOverStockAlertsForProducts',
      'numberOfMonthsToCheckForConsumptionWhenCalculatingOutOfStockProducts',
    ],
  },
  {
    titleKey: 'stocktakes',
    id: 'stocktakes',
    keys: ['blindStocktake', 'warnWhenMissingRecentStocktake'],
  },
];

export const ORDERING_PREFERENCE_CARDS: readonly StorePreferenceCardLayout[] = [
  {
    titleKey: 'configure.store.card.orders',
    id: 'orders',
    keys: [
      'orderInPacks',
      'requisitionAutoFinalise',
      'showIndicativePriceInRequisitions',
      'canCreateInternalOrderFromARequisition',
      'selectDestinationStoreForAnInternalOrder',
      'canChangeTargetMonthsOfStock',
      'showActivityInInternalOrders',
      'showForecastingInInternalOrders',
    ],
  },
  {
    titleKey: 'configure.store.card.purchasing',
    id: 'purchasing',
    keys: ['authorisePurchaseOrder', 'canConfirmOwnTender'],
  },
];

export const SHIPMENTS_PREFERENCE_CARDS: readonly StorePreferenceCardLayout[] =
  [
    {
      titleKey: 'configure.store.card.inbound',
      id: 'inbound',
      keys: [
        'inboundShipmentAutoVerify',
        'externalInboundShipmentLinesMustBeAuthorised',
        'promptForBatchAndExpiryOnInboundShipments',
      ],
    },
    {
      titleKey: 'configure.store.card.statuses',
      id: 'statuses',
      keys: ['invoiceStatusOptions'],
    },
    {
      titleKey: 'returns',
      id: 'returns',
      keys: ['disableManualReturns'],
    },
  ];

export const DISPENSING_PREFERENCE_CARDS: readonly StorePreferenceCardLayout[] =
  [
    {
      titleKey: 'dispensing',
      id: 'dispensing',
      keys: [
        'dispensingScreen',
        'useUnnamedPatient',
        'startWithUnnamedPatient',
        'askForPatientType',
        'doNotPrintPlaceholderLineLabels',
      ],
    },
  ];

/** Every card on the Store pages, page by page. */
export const ALL_PREFERENCE_CARDS: readonly StorePreferenceCardLayout[] = [
  ...GENERAL_PREFERENCE_CARDS,
  ...STOCK_PREFERENCE_CARDS,
  ...ORDERING_PREFERENCE_CARDS,
  ...SHIPMENTS_PREFERENCE_CARDS,
  ...DISPENSING_PREFERENCE_CARDS,
];

/** A card's preferences, in the card's order; any the server doesn't serve
 *  (an older server) are left out. */
export const cardPreferences = (
  preferences: readonly StorePreference[],
  keys: readonly StorePreferenceKey[]
): StorePreference[] =>
  keys.flatMap(key => preferences.filter(preference => preference.key === key));

/*
 * The store properties the General page shows. Population-based forecasting
 * (population served, buffer stock and supply interval) is left out of
 * Independent open mSupply, as programs are; on a central that shares its
 * data with legacy mSupply they stay. Hidden ones are still in the store's
 * properties document, so a save keeps their values.
 */
export const shownPropertyFields = (
  fields: readonly PropertyDefinition[],
  independent: boolean
): PropertyDefinition[] =>
  independent
    ? fields.filter(field => !forecastingKeys.includes(field.property.key))
    : [...fields];

/** A property's value as the read-only card shows it; undefined when unset. */
export const propertyDisplayValue = (value: unknown): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return undefined;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
};
