import { describe, expect, it } from 'vitest';
import {
  SAVED_STORE_PREFERENCE_KEYS,
  type StorePreference,
} from '@/sections/settings/store-editor/storeEditorLogic';
import {
  ALL_PREFERENCE_CARDS,
  cardPreferences,
  propertyDisplayValue,
} from './storePages';
import { storeGeneralPath, storeQuery } from './storeQuery';

// Configure › Store › one store's pages (#3326): where each store preference
// sits, how a property's value shows, and the `?store=` the pages share.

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
