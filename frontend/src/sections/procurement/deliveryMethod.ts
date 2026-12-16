import { t } from '@/intl';

// A quote's delivery method as every screen that shows or changes it reads it
// (sourcing rules § a quote's details): the quote window and Change quote
// window (sourcing ui-surface SR4, SR5), the Evaluate tab (evaluation
// ui-surface EV1, EV2). A quote stores SEA, AIR or ROAD for the three methods
// the quote template lists, and any other method as the supplier gave it.

/** The three delivery methods the template lists, as a quote stores them. */
export const DELIVERY_METHODS = ['SEA', 'AIR', 'ROAD'] as const;

const WORD = {
  SEA: () => t('tender.quote.delivery-method-sea'),
  AIR: () => t('tender.quote.delivery-method-air'),
  ROAD: () => t('tender.quote.delivery-method-road'),
} as const;

const ENGLISH = { SEA: 'sea', AIR: 'air', ROAD: 'road' } as const;

const isListed = (
  method: string
): method is (typeof DELIVERY_METHODS)[number] =>
  (DELIVERY_METHODS as readonly string[]).includes(method);

/** Sea, Air or Road in the user's language, or any other method as given. */
export const deliveryMethodText = (method: string): string =>
  isListed(method) ? WORD[method]() : method;

/**
 * A typed delivery method as a quote stores it: SEA, AIR or ROAD when it is
 * one of them in the user's language or in English, ignoring capitals and
 * extra spaces; otherwise as typed, trimmed. The server matches the English
 * words itself; the user's own language is matched here, since the server
 * doesn't know it.
 */
export const deliveryMethodFromText = (text: string): string => {
  const key = text.trim().replace(/\s+/g, ' ').toLowerCase();
  const listed = DELIVERY_METHODS.find(
    method => ENGLISH[method] === key || WORD[method]().toLowerCase() === key
  );
  return listed ?? text.trim();
};
