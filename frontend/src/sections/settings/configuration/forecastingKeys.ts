// The population-based forecasting properties' keys. Their own small file, as
// the store editor reads them too and must not load Configuration's seed data.
export const BUFFER_STOCK_KEY = 'buffer_stock';
export const SUPPLY_INTERVAL_KEY = 'supply_interval';
export const POPULATION_SERVED_KEY = 'population_served';

export const forecastingKeys: readonly string[] = [
  POPULATION_SERVED_KEY,
  BUFFER_STOCK_KEY,
  SUPPLY_INTERVAL_KEY,
];
