import { describe, expect, it } from 'vitest';
import type { GraphqlResult } from '@/api/graphql';
import type {
  InsertCentralCurrencyResult,
  UpdateCentralCurrencyResult,
} from './currencies.generated';
import {
  canSaveCurrency,
  draftFromCurrency,
  homeCurrency,
  insertCurrencyOutcome,
  insertInput,
  newCurrencyDraft,
  setHome,
  sortedCurrencies,
  updateCurrencyOutcome,
  updateInput,
  type Currency,
} from './currencyEditor';

const zmw: Currency = {
  id: 'zmw',
  code: 'ZMW',
  rate: 1,
  isHomeCurrency: true,
  dateUpdated: null,
  isActive: true,
};
const usd: Currency = {
  id: 'usd',
  code: 'USD',
  rate: 26.85,
  isHomeCurrency: false,
  dateUpdated: '2026-12-01',
  isActive: true,
};
const eur: Currency = {
  id: 'eur',
  code: 'EUR',
  rate: 29.4,
  isHomeCurrency: false,
  dateUpdated: '2026-12-01',
  isActive: false,
};

type InsertAnswer =
  InsertCentralCurrencyResult['centralServer']['currency']['insertCurrency'];
type UpdateAnswer =
  UpdateCentralCurrencyResult['centralServer']['currency']['updateCurrency'];
const insertResult = (
  insertCurrency: InsertAnswer
): GraphqlResult<InsertCentralCurrencyResult> => ({
  kind: 'success',
  data: { centralServer: { currency: { insertCurrency } } },
});
const updateResult = (
  updateCurrency: UpdateAnswer
): GraphqlResult<UpdateCentralCurrencyResult> => ({
  kind: 'success',
  data: { centralServer: { currency: { updateCurrency } } },
});
const insertRefused = (
  typename: Extract<
    InsertAnswer,
    { __typename: 'InsertCentralCurrencyError' }
  >['error']['__typename']
) =>
  insertCurrencyOutcome(
    insertResult({
      __typename: 'InsertCentralCurrencyError',
      error: { __typename: typename, description: 'server says no' },
    })
  );
const updateRefused = (
  typename: Extract<
    UpdateAnswer,
    { __typename: 'UpdateCentralCurrencyError' }
  >['error']['__typename']
) =>
  updateCurrencyOutcome(
    updateResult({
      __typename: 'UpdateCentralCurrencyError',
      error: { __typename: typename, description: 'server says no' },
    })
  );

describe('the list', () => {
  it('shows the home currency first, then the rest by code', () => {
    expect(sortedCurrencies([usd, eur, zmw]).map(c => c.code)).toEqual([
      'ZMW',
      'EUR',
      'USD',
    ]);
  });

  it('finds the home currency, if there is one', () => {
    expect(homeCurrency([usd, zmw])?.code).toBe('ZMW');
    expect(homeCurrency([usd, eur])).toBeUndefined();
  });
});

describe('adding a currency', () => {
  it('starts as an ordinary currency with no rate once there is a home currency', () => {
    expect(newCurrencyDraft('new', true)).toEqual({
      id: 'new',
      code: '',
      rate: undefined,
      isHomeCurrency: false,
      isActive: true,
    });
  });

  it('starts as the home currency, rate 1, when there is none yet', () => {
    expect(newCurrencyDraft('new', false)).toMatchObject({
      isHomeCurrency: true,
      rate: 1,
    });
  });

  it('needs a code and a rate above 0', () => {
    const draft = newCurrencyDraft('new', true);
    expect(canSaveCurrency(draft)).toBe(false);
    expect(canSaveCurrency({ ...draft, code: 'KES' })).toBe(false);
    expect(canSaveCurrency({ ...draft, code: 'KES', rate: 0 })).toBe(false);
    expect(canSaveCurrency({ ...draft, code: '  ', rate: 2 })).toBe(false);
    expect(canSaveCurrency({ ...draft, code: 'KES', rate: 0.21 })).toBe(true);
  });

  it('needs no rate for the home currency, whose rate is 1', () => {
    expect(
      canSaveCurrency({
        ...newCurrencyDraft('new', true),
        code: 'KES',
        isHomeCurrency: true,
      })
    ).toBe(true);
  });

  it('sends the code trimmed and in capitals, with its rate', () => {
    expect(
      insertInput({
        ...newCurrencyDraft('new', true),
        code: ' kes ',
        rate: 0.21,
      })
    ).toEqual({ id: 'new', code: 'KES', rate: 0.21, isHomeCurrency: false });
  });

  it('sends a rate of 1 for a new home currency', () => {
    expect(
      insertInput(
        setHome(
          { ...newCurrencyDraft('new', true), code: 'KES', rate: 5 },
          true
        )
      )
    ).toEqual({ id: 'new', code: 'KES', rate: 1, isHomeCurrency: true });
  });
});

describe('making a currency the home currency', () => {
  it('gives it a rate of 1 and makes it active', () => {
    expect(setHome(draftFromCurrency(eur), true)).toMatchObject({
      isHomeCurrency: true,
      rate: 1,
      isActive: true,
    });
  });

  it('sends the flag, the rate of 1, and active again if it was inactive', () => {
    expect(updateInput(eur, setHome(draftFromCurrency(eur), true))).toEqual({
      id: 'eur',
      rate: 1,
      isHomeCurrency: true,
      isActive: true,
    });
  });

  it('never sends the home flag cleared', () => {
    expect(
      updateInput(zmw, { ...draftFromCurrency(zmw), isHomeCurrency: false })
    ).toEqual({ id: 'zmw' });
  });
});

describe('changing a currency', () => {
  it('sends only the fields that changed', () => {
    expect(updateInput(usd, draftFromCurrency(usd))).toEqual({ id: 'usd' });
    expect(updateInput(usd, { ...draftFromCurrency(usd), rate: 27 })).toEqual({
      id: 'usd',
      rate: 27,
    });
    expect(
      updateInput(usd, { ...draftFromCurrency(usd), code: 'usd' })
    ).toEqual({ id: 'usd' });
  });

  it('keeps the saved rate while the rate box is empty', () => {
    const draft = { ...draftFromCurrency(usd), rate: undefined };
    expect(canSaveCurrency(draft)).toBe(false);
    expect(updateInput(usd, draft)).toEqual({ id: 'usd' });
  });

  it('makes a currency inactive, or active again', () => {
    expect(
      updateInput(usd, { ...draftFromCurrency(usd), isActive: false })
    ).toEqual({ id: 'usd', isActive: false });
    expect(
      updateInput(eur, { ...draftFromCurrency(eur), isActive: true })
    ).toEqual({ id: 'eur', isActive: true });
  });
});

describe('what a save comes back as', () => {
  it('is saved when the currency comes back', () => {
    expect(
      insertCurrencyOutcome(
        insertResult({ __typename: 'CentralCurrencyNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
    expect(
      updateCurrencyOutcome(
        updateResult({ __typename: 'CentralCurrencyNode', id: 'x' })
      )
    ).toEqual({ kind: 'saved' });
  });

  it('puts a missing, malformed or taken code beside Code', () => {
    expect(insertRefused('CentralCurrencyCodeRequired')).toMatchObject({
      field: 'code',
      messageKey: 'configure.currencies.code-required',
    });
    expect(updateRefused('CentralCurrencyCodeInvalid')).toMatchObject({
      field: 'code',
      messageKey: 'configure.currencies.code-invalid',
    });
    expect(insertRefused('UniqueValueViolation')).toMatchObject({
      field: 'code',
      messageKey: 'configure.currencies.code-taken',
    });
  });

  it('puts a rate refusal beside Rate', () => {
    expect(updateRefused('CentralCurrencyRateNotPositive')).toMatchObject({
      field: 'rate',
      messageKey: 'configure.currencies.rate-not-positive',
    });
    expect(insertRefused('CentralCurrencyHomeRateNotOne')).toMatchObject({
      field: 'rate',
      messageKey: 'configure.currencies.home-rate-not-one',
    });
  });

  it('puts a refused home-currency move beside the home currency box', () => {
    expect(updateRefused('CentralCurrencyHomeCurrencyInUse')).toMatchObject({
      field: 'home',
      messageKey: 'configure.currencies.home-in-use',
    });
    expect(insertRefused('CentralCurrencyNoHomeCurrency')).toMatchObject({
      field: 'home',
      messageKey: 'configure.currencies.no-home',
    });
  });

  it('puts a rule about the whole currency in the banner', () => {
    expect(updateRefused('CentralCurrencyHomeCurrencyInactive')).toMatchObject({
      field: 'form',
      messageKey: 'configure.currencies.home-inactive',
    });
    expect(insertRefused('RecordAlreadyExist')).toMatchObject({
      field: 'form',
      messageKey: 'configure.currencies.already-exists',
    });
    expect(updateRefused('RecordNotFound')).toMatchObject({
      field: 'form',
      messageKey: 'configure.currencies.not-found',
    });
  });

  it("falls back to the server's description for a rule it doesn't know", () => {
    expect(
      updateCurrencyOutcome({
        kind: 'success',
        data: {
          centralServer: {
            currency: {
              updateCurrency: {
                __typename: 'UpdateCentralCurrencyError',
                error: {
                  // A rule a newer server might add.
                  __typename: 'SomethingNew' as 'RecordNotFound',
                  description: 'something new',
                },
              },
            },
          },
        },
      })
    ).toEqual({ kind: 'rejected-unknown', description: 'something new' });
  });

  it('leaves a failed call to the global error modal', () => {
    expect(insertCurrencyOutcome({ kind: 'unexpectedError' })).toEqual({
      kind: 'failed',
    });
  });
});
