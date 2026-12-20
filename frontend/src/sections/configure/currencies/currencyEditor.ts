import type { GraphqlResult } from '@/api/graphql';
import type { ErrorRule, ErrorTypename } from '../shared/saveOutcome';
import { saveOutcome } from '../shared/saveOutcome';
import type {
  CentralCurrenciesResult,
  InsertCentralCurrencyResult,
  InsertCentralCurrencyVariables,
  UpdateCentralCurrencyResult,
  UpdateCentralCurrencyVariables,
} from './currencies.generated';

/*
 * Configure › Currencies — the editor's logic, pure so it is pinned by tests
 * (currencyEditor.test.ts): the list's order, the draft, what each save sends,
 * and where each rule the server can name shows its message.
 *
 * The home currency is the one every other rate is against, so its own rate
 * is 1 and is never edited. Making another currency the home currency moves
 * the flag to it (the server does that in the same save, or refuses with
 * CentralCurrencyHomeCurrencyInUse when records are valued in the old one).
 * The home flag is only ever SET from here: the home currency itself stays
 * home until another takes the flag.
 */

export type Currency =
  CentralCurrenciesResult['centralServer']['currency']['currencies']['nodes'][number];

/** The fields the dialog edits. `rate` is undefined while the box is empty;
 *  `isActive` only applies to an edit (a new currency is active). */
export interface CurrencyDraft {
  id: string;
  code: string;
  rate: number | undefined;
  isHomeCurrency: boolean;
  isActive: boolean;
}

/** The form's fields a rule's message can go beside. */
export type CurrencyField = 'code' | 'rate' | 'home';

/** The list: the home currency first, then by code. */
export const sortedCurrencies = (currencies: readonly Currency[]): Currency[] =>
  [...currencies].sort(
    (a, b) =>
      Number(b.isHomeCurrency) - Number(a.isHomeCurrency) ||
      a.code.localeCompare(b.code)
  );

/** The home currency, if there is one yet. */
export const homeCurrency = (
  currencies: readonly Currency[]
): Currency | undefined => currencies.find(c => c.isHomeCurrency);

/** A new currency. With no home currency yet, the first one added must be
 *  it (the server refuses a save that leaves none:
 *  CentralCurrencyNoHomeCurrency). */
export const newCurrencyDraft = (
  id: string,
  hasHomeCurrency: boolean
): CurrencyDraft => ({
  id,
  code: '',
  rate: hasHomeCurrency ? undefined : 1,
  isHomeCurrency: !hasHomeCurrency,
  isActive: true,
});

export const draftFromCurrency = (currency: Currency): CurrencyDraft => ({
  id: currency.id,
  code: currency.code,
  rate: currency.rate,
  isHomeCurrency: currency.isHomeCurrency,
  isActive: currency.isActive,
});

/** Ticking "home currency": its rate becomes 1, and it is active (the home
 *  currency can't be inactive). Unticking only applies to a currency that was
 *  not home when the dialog opened. */
export const setHome = (
  draft: CurrencyDraft,
  isHomeCurrency: boolean
): CurrencyDraft =>
  isHomeCurrency
    ? { ...draft, isHomeCurrency, rate: 1, isActive: true }
    : { ...draft, isHomeCurrency };

/** What is sent as the code: trimmed, in capitals (an ISO 4217 code). */
const codeOf = (draft: CurrencyDraft): string =>
  draft.code.trim().toUpperCase();

/** What is sent as the rate: 1 for the home currency. */
const rateOf = (draft: CurrencyDraft): number | undefined =>
  draft.isHomeCurrency ? 1 : draft.rate;

/** Save is offered once there is a code and, for a currency that is not the
 *  home currency, a rate above 0. The server checks both too. */
export const canSaveCurrency = (draft: CurrencyDraft): boolean => {
  const rate = rateOf(draft);
  return codeOf(draft).length > 0 && rate !== undefined && rate > 0;
};

export const insertInput = (
  draft: CurrencyDraft
): InsertCentralCurrencyVariables['input'] => ({
  id: draft.id,
  code: codeOf(draft),
  rate: rateOf(draft) ?? 0,
  isHomeCurrency: draft.isHomeCurrency,
});

/** An edit sends only the fields that changed: a field left out keeps its
 *  saved value. The home flag is only ever sent set. */
export const updateInput = (
  currency: Currency,
  draft: CurrencyDraft
): UpdateCentralCurrencyVariables['input'] => {
  const input: UpdateCentralCurrencyVariables['input'] = { id: currency.id };
  const code = codeOf(draft);
  if (code !== currency.code) input.code = code;
  const rate = rateOf(draft);
  if (rate !== undefined && rate !== currency.rate) input.rate = rate;
  if (draft.isHomeCurrency && !currency.isHomeCurrency)
    input.isHomeCurrency = true;
  if (draft.isActive !== currency.isActive) input.isActive = draft.isActive;
  return input;
};

export const INSERT_CURRENCY_RULES: Record<
  ErrorTypename<
    InsertCentralCurrencyResult['centralServer']['currency']['insertCurrency']
  >,
  ErrorRule<CurrencyField>
> = {
  CentralCurrencyCodeRequired: {
    field: 'code',
    messageKey: 'configure.currencies.code-required',
  },
  CentralCurrencyCodeInvalid: {
    field: 'code',
    messageKey: 'configure.currencies.code-invalid',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.currencies.code-taken',
  },
  CentralCurrencyRateNotPositive: {
    field: 'rate',
    messageKey: 'configure.currencies.rate-not-positive',
  },
  CentralCurrencyHomeRateNotOne: {
    field: 'rate',
    messageKey: 'configure.currencies.home-rate-not-one',
  },
  CentralCurrencyHomeCurrencyInUse: {
    field: 'home',
    messageKey: 'configure.currencies.home-in-use',
  },
  CentralCurrencyNoHomeCurrency: {
    field: 'home',
    messageKey: 'configure.currencies.no-home',
  },
  RecordAlreadyExist: {
    field: 'form',
    messageKey: 'configure.currencies.already-exists',
  },
};

export const UPDATE_CURRENCY_RULES: Record<
  ErrorTypename<
    UpdateCentralCurrencyResult['centralServer']['currency']['updateCurrency']
  >,
  ErrorRule<CurrencyField>
> = {
  CentralCurrencyCodeRequired: {
    field: 'code',
    messageKey: 'configure.currencies.code-required',
  },
  CentralCurrencyCodeInvalid: {
    field: 'code',
    messageKey: 'configure.currencies.code-invalid',
  },
  UniqueValueViolation: {
    field: 'code',
    messageKey: 'configure.currencies.code-taken',
  },
  CentralCurrencyRateNotPositive: {
    field: 'rate',
    messageKey: 'configure.currencies.rate-not-positive',
  },
  CentralCurrencyHomeRateNotOne: {
    field: 'rate',
    messageKey: 'configure.currencies.home-rate-not-one',
  },
  CentralCurrencyHomeCurrencyInUse: {
    field: 'home',
    messageKey: 'configure.currencies.home-in-use',
  },
  CentralCurrencyNoHomeCurrency: {
    field: 'home',
    messageKey: 'configure.currencies.no-home',
  },
  CentralCurrencyHomeCurrencyInactive: {
    field: 'form',
    messageKey: 'configure.currencies.home-inactive',
  },
  RecordNotFound: {
    field: 'form',
    messageKey: 'configure.currencies.not-found',
  },
};

export const insertCurrencyOutcome = (
  result: GraphqlResult<InsertCentralCurrencyResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.currency.insertCurrency,
    INSERT_CURRENCY_RULES
  );

export const updateCurrencyOutcome = (
  result: GraphqlResult<UpdateCentralCurrencyResult>
) =>
  saveOutcome(
    result,
    data => data.centralServer.currency.updateCurrency,
    UPDATE_CURRENCY_RULES
  );
