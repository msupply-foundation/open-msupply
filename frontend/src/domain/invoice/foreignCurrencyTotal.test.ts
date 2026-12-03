import { describe, expect, it } from 'vitest';
import {
  foreignCurrencyTotal,
  formatForeignTotal,
} from './foreignCurrencyTotal';

// ui-surface § Foreign currency (inbound and outbound)
describe('foreignCurrencyTotal', () => {
  it('shows the total of a shipment in a foreign currency', () => {
    expect(foreignCurrencyTotal(29, { isHomeCurrency: false })).toBe(29);
  });

  it('shows 0 in a foreign currency when no line has a foreign price', () => {
    // SQLite sends null where Postgres sends 0 (no lines, or placeholders only)
    expect(foreignCurrencyTotal(null, { isHomeCurrency: false })).toBe(0);
    expect(foreignCurrencyTotal(0, { isHomeCurrency: false })).toBe(0);
  });

  it('shows nothing in the home currency, whatever the server sends', () => {
    // Postgres sends 0 where SQLite sends null
    expect(foreignCurrencyTotal(0, { isHomeCurrency: true })).toBeUndefined();
    expect(
      foreignCurrencyTotal(null, { isHomeCurrency: true })
    ).toBeUndefined();
  });

  it('shows nothing when the shipment has no currency', () => {
    expect(foreignCurrencyTotal(0, null)).toBeUndefined();
    expect(foreignCurrencyTotal(undefined, undefined)).toBeUndefined();
  });
});

describe('formatForeignTotal', () => {
  it('shows a total of 0, and a dash only when there is no total', () => {
    expect(formatForeignTotal(0, 'AUD')).toMatch(/0\.00/);
    expect(formatForeignTotal(undefined, 'AUD')).toBe('—');
  });
});
