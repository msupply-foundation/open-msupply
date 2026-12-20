import type { GraphqlResult } from '@/api/graphql';
import type { LocaleKey } from '@/intl';
import type { SaveOutcome } from '../shared/saveOutcome';
import type {
  CentralStorePreferenceRowFragment,
  UpdateCentralStorePreferencesResult,
  UpdateCentralStorePreferencesVariables,
} from './storeRecords.generated';

/*
 * Configure › Store › Stores › a store — its 17 legacy store preferences (the
 * store_preference row legacy mSupply used to own), edited a card at a time.
 * Pure, so it is pinned by tests (preferencesEditor.test.ts): what a card's
 * save sends, and where each rule the server can name shows its message.
 *
 * Each card copies the saved preferences into its draft when Edit opens it,
 * and only its own fields can change there; the save sends the fields that
 * differ from what is saved, so a card never overwrites another's.
 */

export type StorePreferences = CentralStorePreferenceRowFragment;

/** Everything a card can change: the preferences without the store they
 *  belong to. */
export type PreferencesDraft = Omit<StorePreferences, 'storeId'>;

/** A preference a rule's message can go beside. */
export type PreferenceField = keyof PreferencesDraft;

export const draftFromPreferences = ({
  storeId: _storeId,
  ...draft
}: StorePreferences): PreferencesDraft => draft;

/** The update for `forStoreId`: only the preferences that changed from
 *  `saved` — what the panel's draft was copied from when Edit opened it.
 *  Each of the 17 is spelled out, so a preference added to the schema is a
 *  choice here, not something sent by accident. */
export const preferencesInput = (
  forStoreId: string,
  saved: StorePreferences,
  draft: PreferencesDraft
): UpdateCentralStorePreferencesVariables['input'] => {
  const input: UpdateCentralStorePreferencesVariables['input'] = {
    storeId: forStoreId,
  };
  if (draft.packToOne !== saved.packToOne) input.packToOne = draft.packToOne;
  if (
    draft.responseRequisitionRequiresAuthorisation !==
    saved.responseRequisitionRequiresAuthorisation
  )
    input.responseRequisitionRequiresAuthorisation =
      draft.responseRequisitionRequiresAuthorisation;
  if (
    draft.requestRequisitionRequiresAuthorisation !==
    saved.requestRequisitionRequiresAuthorisation
  )
    input.requestRequisitionRequiresAuthorisation =
      draft.requestRequisitionRequiresAuthorisation;
  if (draft.omProgramModule !== saved.omProgramModule)
    input.omProgramModule = draft.omProgramModule;
  if (draft.vaccineModule !== saved.vaccineModule)
    input.vaccineModule = draft.vaccineModule;
  if (draft.issueInForeignCurrency !== saved.issueInForeignCurrency)
    input.issueInForeignCurrency = draft.issueInForeignCurrency;
  if (
    draft.monthlyConsumptionLookBackPeriod !==
    saved.monthlyConsumptionLookBackPeriod
  )
    input.monthlyConsumptionLookBackPeriod =
      draft.monthlyConsumptionLookBackPeriod;
  if (draft.monthsLeadTime !== saved.monthsLeadTime)
    input.monthsLeadTime = draft.monthsLeadTime;
  if (draft.monthsOverstock !== saved.monthsOverstock)
    input.monthsOverstock = draft.monthsOverstock;
  if (draft.monthsUnderstock !== saved.monthsUnderstock)
    input.monthsUnderstock = draft.monthsUnderstock;
  if (draft.monthsItemsExpire !== saved.monthsItemsExpire)
    input.monthsItemsExpire = draft.monthsItemsExpire;
  if (draft.stocktakeFrequency !== saved.stocktakeFrequency)
    input.stocktakeFrequency = draft.stocktakeFrequency;
  if (draft.extraFieldsInRequisition !== saved.extraFieldsInRequisition)
    input.extraFieldsInRequisition = draft.extraFieldsInRequisition;
  if (
    draft.keepRequisitionLinesWithZeroRequestedQuantityOnFinalised !==
    saved.keepRequisitionLinesWithZeroRequestedQuantityOnFinalised
  )
    input.keepRequisitionLinesWithZeroRequestedQuantityOnFinalised =
      draft.keepRequisitionLinesWithZeroRequestedQuantityOnFinalised;
  if (
    draft.useConsumptionAndStockFromCustomersForInternalOrders !==
    saved.useConsumptionAndStockFromCustomersForInternalOrders
  )
    input.useConsumptionAndStockFromCustomersForInternalOrders =
      draft.useConsumptionAndStockFromCustomersForInternalOrders;
  if (
    draft.manuallyLinkInternalOrderToInboundShipment !==
    saved.manuallyLinkInternalOrderToInboundShipment
  )
    input.manuallyLinkInternalOrderToInboundShipment =
      draft.manuallyLinkInternalOrderToInboundShipment;
  if (
    draft.editPrescribedQuantityOnPrescription !==
    saved.editPrescribedQuantityOnPrescription
  )
    input.editPrescribedQuantityOnPrescription =
      draft.editPrescribedQuantityOnPrescription;
  return input;
};

/** Whether a card's draft changes anything (Save is held back until then). */
export const preferencesChanged = (
  saved: StorePreferences,
  draft: PreferencesDraft
): boolean => Object.keys(preferencesInput('', saved, draft)).length > 1;

type PreferencesError = Extract<
  UpdateCentralStorePreferencesResult['centralServer']['storePreference']['updateStorePreferences'],
  { error: unknown }
>['error'];
type MonthsField = Extract<PreferencesError, { field: unknown }>['field'];

/** The preference each `CentralStorePreferenceMonthsNegative.field` names. */
export const MONTHS_FIELD: Record<MonthsField, PreferenceField> = {
  MONTHS_LEAD_TIME: 'monthsLeadTime',
  MONTHS_OVERSTOCK: 'monthsOverstock',
  MONTHS_UNDERSTOCK: 'monthsUnderstock',
  MONTHS_ITEMS_EXPIRE: 'monthsItemsExpire',
  STOCKTAKE_FREQUENCY: 'stocktakeFrequency',
};

const MONTHS_NEGATIVE: LocaleKey =
  'configure.store-records.error.months-negative';

/** A save's result as what the card shows. A negative month count names its
 *  field in the error itself (`CentralStorePreferenceMonthsNegative.field`),
 *  so this cannot be a fixed table of typename → field as the store's rules
 *  are. */
export const preferencesOutcome = (
  result: GraphqlResult<UpdateCentralStorePreferencesResult>
): SaveOutcome<PreferenceField> => {
  if (result.kind !== 'success') return { kind: 'failed' };
  const answer =
    result.data.centralServer.storePreference.updateStorePreferences;
  if (answer.__typename === 'CentralStorePreferenceNode')
    return { kind: 'saved' };
  const error = answer.error;
  const description = error.description;
  switch (error.__typename) {
    case 'CentralStorePreferenceMonthsNegative':
      return {
        kind: 'rejected',
        // A field a newer server adds goes in the banner.
        field: Object.hasOwn(MONTHS_FIELD, error.field)
          ? MONTHS_FIELD[error.field]
          : 'form',
        messageKey: MONTHS_NEGATIVE,
      };
    case 'CentralStorePreferenceLookBackBelowOne':
      return {
        kind: 'rejected',
        field: 'monthlyConsumptionLookBackPeriod',
        messageKey: 'configure.store-records.error.look-back-below-one',
      };
    case 'RecordNotFound':
      return {
        kind: 'rejected',
        field: 'form',
        messageKey: 'configure.store-records.error.not-found',
      };
    default:
      // A rule this screen has no message for (a newer server).
      return { kind: 'rejected-unknown', description };
  }
};

/** The preferences as an update saved them; undefined when the save did not
 *  go through. */
export const savedPreferences = (
  result: GraphqlResult<UpdateCentralStorePreferencesResult>
): StorePreferences | undefined => {
  if (result.kind !== 'success') return undefined;
  const answer =
    result.data.centralServer.storePreference.updateStorePreferences;
  if (answer.__typename !== 'CentralStorePreferenceNode') return undefined;
  const { __typename: _typename, ...preferences } = answer;
  return preferences;
};
