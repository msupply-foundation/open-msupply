import { isDirectContracting, type SourcingType } from './priceBlind';

/*
 * What the Evaluate tab's list does differently on a direct-contracting
 * tender (spec/procurement/evaluation rules § direct contracting, ui-surface
 * EV1 › tender lines), all front end only. Its quotes can't be
 * preferred, so the list shows how many are acceptable in place of the
 * preferred quote. The line page's differences live with what they change:
 * the decisions offered (judging.decisionOptions) and the price blind
 * (priceBlind.showsPriceSwitch, showsRatesButton, startsPriceBlind).
 */

/**
 * The Preferred quote and Total columns show on a competitive tender only.
 * On a direct-contracting tender, Acceptable moves into the Preferred quote
 * column's place.
 */
export const showsPreferredColumns = (sourcingType: SourcingType): boolean =>
  !isDirectContracting(sourcingType);

/** Where the Acceptable column sits: at the end of the default columns, or
 *  in the Preferred quote column's place on a direct-contracting tender. */
export const acceptablePlace = (
  sourcingType: SourcingType
): 'preferredQuote' | 'end' =>
  isDirectContracting(sourcingType) ? 'preferredQuote' : 'end';
