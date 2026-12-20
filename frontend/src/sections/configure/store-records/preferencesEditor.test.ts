import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type { UpdateCentralStorePreferencesResult } from './storeRecords.generated';
import {
  draftFromPreferences,
  preferencesChanged,
  preferencesInput,
  preferencesOutcome,
  savedPreferences,
  type StorePreferences,
} from './preferencesEditor';

const saved: StorePreferences = {
  storeId: 'store-clinic',
  packToOne: false,
  responseRequisitionRequiresAuthorisation: true,
  requestRequisitionRequiresAuthorisation: false,
  omProgramModule: true,
  vaccineModule: false,
  issueInForeignCurrency: false,
  monthlyConsumptionLookBackPeriod: 3,
  monthsLeadTime: 1,
  monthsOverstock: 4,
  monthsUnderstock: 2,
  monthsItemsExpire: 3,
  stocktakeFrequency: 1,
  extraFieldsInRequisition: false,
  keepRequisitionLinesWithZeroRequestedQuantityOnFinalised: false,
  useConsumptionAndStockFromCustomersForInternalOrders: false,
  manuallyLinkInternalOrderToInboundShipment: false,
  editPrescribedQuantityOnPrescription: false,
};

type Answer =
  UpdateCentralStorePreferencesResult['centralServer']['storePreference']['updateStorePreferences'];
const result = (
  updateStorePreferences: Answer
): GraphqlResult<UpdateCentralStorePreferencesResult> => ({
  kind: 'success',
  data: { centralServer: { storePreference: { updateStorePreferences } } },
});

describe('a panel’s draft', () => {
  it('is the saved preferences, without the store they belong to', () => {
    const draft = draftFromPreferences(saved);
    expect('storeId' in draft).toBe(false);
    expect(draft.monthsLeadTime).toBe(1);
  });

  it('changes nothing until a value differs from what is saved', () => {
    expect(preferencesChanged(saved, draftFromPreferences(saved))).toBe(false);
    expect(
      preferencesChanged(saved, {
        ...draftFromPreferences(saved),
        packToOne: true,
      })
    ).toBe(true);
  });
});

describe('saving a panel', () => {
  it('names the store being edited, not the one signed in to', () => {
    expect(
      preferencesInput('store-clinic', saved, draftFromPreferences(saved))
    ).toEqual({ storeId: 'store-clinic' });
  });

  it('sends only the preferences that changed', () => {
    expect(
      preferencesInput('store-clinic', saved, {
        ...draftFromPreferences(saved),
        omProgramModule: false,
        vaccineModule: true,
      })
    ).toEqual({
      storeId: 'store-clinic',
      omProgramModule: false,
      vaccineModule: true,
    });
    expect(
      preferencesInput('store-clinic', saved, {
        ...draftFromPreferences(saved),
        monthsUnderstock: 1.5,
        monthsOverstock: 6,
        monthlyConsumptionLookBackPeriod: 12,
      })
    ).toEqual({
      storeId: 'store-clinic',
      monthsUnderstock: 1.5,
      monthsOverstock: 6,
      monthlyConsumptionLookBackPeriod: 12,
    });
  });

  it('leaves alone what another panel saved while this one was open', () => {
    // Features opened, then Ordering saved a new lead time. Features' draft
    // still holds the old lead time, but it never changed it, so it is not
    // sent: the save compares with what Features was opened on.
    const featuresOpenedOn = saved;
    const featuresDraft = {
      ...draftFromPreferences(featuresOpenedOn),
      vaccineModule: true,
    };
    expect(
      preferencesInput('store-clinic', featuresOpenedOn, featuresDraft)
    ).toEqual({ storeId: 'store-clinic', vaccineModule: true });
  });

  it('sends every one of the 17 preferences when each has changed', () => {
    const flipped = {
      packToOne: true,
      responseRequisitionRequiresAuthorisation: false,
      requestRequisitionRequiresAuthorisation: true,
      omProgramModule: false,
      vaccineModule: true,
      issueInForeignCurrency: true,
      monthlyConsumptionLookBackPeriod: 6,
      monthsLeadTime: 2,
      monthsOverstock: 5,
      monthsUnderstock: 3,
      monthsItemsExpire: 6,
      stocktakeFrequency: 2,
      extraFieldsInRequisition: true,
      keepRequisitionLinesWithZeroRequestedQuantityOnFinalised: true,
      useConsumptionAndStockFromCustomersForInternalOrders: true,
      manuallyLinkInternalOrderToInboundShipment: true,
      editPrescribedQuantityOnPrescription: true,
    };
    expect(preferencesInput('store-clinic', saved, flipped)).toEqual({
      storeId: 'store-clinic',
      ...flipped,
    });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the preferences come back, and shows them', () => {
    const answer = result({
      __typename: 'CentralStorePreferenceNode',
      ...saved,
      packToOne: true,
    });
    expect(preferencesOutcome(answer)).toEqual({ kind: 'saved' });
    expect(savedPreferences(answer)).toEqual({ ...saved, packToOne: true });
  });

  it('puts a negative month count beside the field the server names', () => {
    const negative = (
      field: Extract<
        Extract<Answer, { error: unknown }>['error'],
        { field: unknown }
      >['field']
    ) =>
      preferencesOutcome(
        result({
          __typename: 'UpdateCentralStorePreferencesError',
          error: {
            __typename: 'CentralStorePreferenceMonthsNegative',
            field,
            description: '',
          },
        })
      );
    expect(negative('MONTHS_LEAD_TIME')).toEqual({
      kind: 'rejected',
      field: 'monthsLeadTime',
      messageKey: 'configure.store-records.error.months-negative',
    });
    const fieldOf = (outcome: ReturnType<typeof negative>) =>
      outcome.kind === 'rejected' ? outcome.field : undefined;
    expect(fieldOf(negative('MONTHS_OVERSTOCK'))).toBe('monthsOverstock');
    expect(fieldOf(negative('MONTHS_UNDERSTOCK'))).toBe('monthsUnderstock');
    expect(fieldOf(negative('MONTHS_ITEMS_EXPIRE'))).toBe('monthsItemsExpire');
    expect(fieldOf(negative('STOCKTAKE_FREQUENCY'))).toBe('stocktakeFrequency');
  });

  it('puts a look-back under one month beside the look-back', () => {
    expect(
      preferencesOutcome(
        result({
          __typename: 'UpdateCentralStorePreferencesError',
          error: {
            __typename: 'CentralStorePreferenceLookBackBelowOne',
            description: '',
          },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'monthlyConsumptionLookBackPeriod',
      messageKey: 'configure.store-records.error.look-back-below-one',
    });
  });

  it('puts a vanished store in the banner', () => {
    expect(
      preferencesOutcome(
        result({
          __typename: 'UpdateCentralStorePreferencesError',
          error: { __typename: 'RecordNotFound', description: '' },
        })
      )
    ).toEqual({
      kind: 'rejected',
      field: 'form',
      messageKey: 'configure.store-records.error.not-found',
    });
  });

  it('leaves a failed call to the global error modal', () => {
    const failed: GraphqlResult<UpdateCentralStorePreferencesResult> = {
      kind: 'unexpectedError',
    };
    expect(preferencesOutcome(failed)).toEqual({ kind: 'failed' });
    expect(savedPreferences(failed)).toBeUndefined();
  });
});
