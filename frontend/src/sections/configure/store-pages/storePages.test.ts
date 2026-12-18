import { describe, expect, it } from 'vitest';
import {
  SAVED_STORE_PREFERENCE_KEYS,
  type PropertyDefinition,
  type StorePreference,
} from '@/sections/settings/store-editor/storeEditorLogic';
import {
  ALL_PREFERENCE_CARDS,
  cardPreferences,
  propertyDisplayValue,
  shownPropertyFields,
} from './storePages';
import { storeGeneralPath, storeQuery } from './storeQuery';

// Configure › Store › one store's pages (#3326): where each store preference
// sits, which properties General shows, and the `?store=` the pages share.

describe('the store preferences on the Store pages', () => {
  it('puts every preference the store editor saves on exactly one card', () => {
    const placed = ALL_PREFERENCE_CARDS.flatMap(card => card.keys);
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed].sort()).toEqual([...SAVED_STORE_PREFERENCE_KEYS].sort());
  });

  it('shows a card’s preferences in the card’s order, leaving out any the server does not serve', () => {
    const served = [
      { key: 'blindStocktake' },
      { key: 'orderInPacks' },
    ] as StorePreference[];
    expect(
      cardPreferences(served, [
        'orderInPacks',
        'requisitionAutoFinalise',
        'blindStocktake',
      ]).map(preference => preference.key)
    ).toEqual(['orderInPacks', 'blindStocktake']);
  });
});

describe('the properties on Store › General', () => {
  const definition = (key: string) =>
    ({ property: { key, name: key } }) as PropertyDefinition;
  const fields = [
    definition('facility_type'),
    definition('population_served'),
    definition('buffer_stock'),
    definition('supply_interval'),
    definition('supply_level'),
  ];

  it('leaves out population-based forecasting on an independent central, as programs are', () => {
    expect(
      shownPropertyFields(fields, true).map(field => field.property.key)
    ).toEqual(['facility_type', 'supply_level']);
  });

  it('keeps them on a central with legacy mSupply', () => {
    expect(shownPropertyFields(fields, false)).toEqual(fields);
  });

  it('shows an unset property as unset, and a value as text', () => {
    expect(propertyDisplayValue(undefined)).toBeUndefined();
    expect(propertyDisplayValue(null)).toBeUndefined();
    expect(propertyDisplayValue('')).toBeUndefined();
    expect(propertyDisplayValue(1200)).toBe('1200');
    expect(propertyDisplayValue('Hospital')).toBe('Hospital');
  });
});

describe('the store the pages are on', () => {
  it('leaves the address plain for the store you are signed in to', () => {
    expect(storeQuery('store-a', 'store-a')).toBe('');
    expect(storeQuery(undefined, 'store-a')).toBe('');
  });

  it('names another store in `?store=`', () => {
    expect(storeQuery('store b', 'store-a')).toBe('?store=store%20b');
    expect(storeGeneralPath('store-b', 'store-a')).toBe(
      'configure/store-general?store=store-b'
    );
    expect(storeGeneralPath('store-a', 'store-a')).toBe(
      'configure/store-general'
    );
  });
});
