import type { TenderFrameFragment } from '../procurement/tender.generated';

/*
 * Price blind evaluation (spec/procurement/evaluation rules § price blind
 * evaluation, ui-surface EV2 › line page states), all front end only: whether
 * a line page starts price blind, whether prices show, and what Show prices
 * and the Exchange rates window do to that. Plain functions over one small
 * state the Evaluate tab keeps for as long as the tender is open, so the
 * choice holds as the user moves between the tender's lines.
 */

export type TenderMethod = NonNullable<TenderFrameFragment['method']>;
export type SourcingType = TenderFrameFragment['sourcingType'];

/** The preference's value until it is changed (data § preferences). Used
 *  while the preference can't be read, so a line never opens with prices it
 *  should have hidden. */
export const DEFAULT_PRICE_BLIND_METHODS: readonly TenderMethod[] = [
  'RFQ',
  'RFT',
];

/** A direct-contracting tender is never price blind: there is no one to
 *  compare its supplier with. */
export const isDirectContracting = (sourcingType: SourcingType): boolean =>
  sourcingType === 'DIRECT_CONTRACTING';

/** Show prices is a switch on a competitive tender. It needs no ability of
 *  its own: anyone who can see the quotes can show their prices. */
export const showsPriceSwitch = (sourcingType: SourcingType): boolean =>
  !isDirectContracting(sourcingType);

/** A direct-contracting tender shows Exchange rates in its place while the
 *  rates aren't confirmed. */
export const showsRatesButton = (
  sourcingType: SourcingType,
  ratesConfirmed: boolean
): boolean => isDirectContracting(sourcingType) && !ratesConfirmed;

/**
 * Whether a tender's line page starts price blind: a competitive tender whose
 * method the preference lists.
 */
export const startsPriceBlind = (
  sourcingType: SourcingType,
  method: TenderMethod | null,
  blindMethods: readonly TenderMethod[]
): boolean =>
  !isDirectContracting(sourcingType) &&
  method !== null &&
  blindMethods.includes(method);

/**
 * - `choice`: whether the user showed (true) or hid (false) prices while the
 *   tender is open; undefined until they do, when each line starts as the
 *   preference says.
 * - `awaitingRates`: the Exchange rates window is open because prices were
 *   asked for before the rates were confirmed.
 */
export type PriceBlindState = {
  choice: boolean | undefined;
  awaitingRates: boolean;
};

export const INITIAL_PRICE_BLIND: PriceBlindState = {
  choice: undefined,
  awaitingRates: false,
};

/** Whether the line's prices show: wanted (the user's choice, else where
 *  the line starts) and the rates confirmed. */
export const pricesShown = (
  state: PriceBlindState,
  startsBlind: boolean,
  ratesConfirmed: boolean
): boolean => ratesConfirmed && (state.choice ?? !startsBlind);

/**
 * Show prices turned on or off. On, with the rates confirmed, shows them; on
 * before then opens the Exchange rates window first. Off hides them.
 */
export const setShowPrices = (
  state: PriceBlindState,
  on: boolean,
  ratesConfirmed: boolean
): PriceBlindState => {
  if (!on) return { choice: false, awaitingRates: false };
  if (ratesConfirmed) return { choice: true, awaitingRates: false };
  return { ...state, awaitingRates: true };
};

/**
 * A line opens. One that starts with prices while the rates aren't confirmed
 * opens the Exchange rates window as it opens, unless the user has already
 * shown or hidden prices on this tender.
 */
export const arriveAtLine = (
  state: PriceBlindState,
  startsBlind: boolean,
  ratesConfirmed: boolean
): PriceBlindState =>
  state.choice === undefined &&
  !startsBlind &&
  !ratesConfirmed &&
  !state.awaitingRates
    ? { ...state, awaitingRates: true }
    : state;

/**
 * The Exchange rates window closed. Opened for prices, confirming shows them
 * and leaving without confirming keeps the line price blind; Show prices then
 * opens the window again.
 */
export const ratesWindowClosed = (
  state: PriceBlindState,
  ratesConfirmed: boolean
): PriceBlindState =>
  state.awaitingRates
    ? { choice: ratesConfirmed, awaitingRates: false }
    : state;
