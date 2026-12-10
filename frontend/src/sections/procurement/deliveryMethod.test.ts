import { describe, expect, it, vi } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import {
  DELIVERY_METHODS,
  deliveryMethodFromText,
  deliveryMethodText,
} from './deliveryMethod';

// A quote's delivery method as screens show it and as the user types it
// (spec/procurement/sourcing rules § a quote's details): SEA, AIR or ROAD
// read as Sea, Air and Road in the user's language, any other method as the
// supplier gave it. `t` answers in French here, so the tests show the user's
// language and English are both matched; the English words are checked in the
// catalogue.

const FRENCH: Record<string, string> = {
  'tender.quote.delivery-method-sea': 'Mer',
  'tender.quote.delivery-method-air': 'Avion',
  'tender.quote.delivery-method-road': 'Route',
};

vi.mock('@/intl', async original => ({
  ...(await original<typeof import('@/intl')>()),
  t: (key: string) => FRENCH[key] ?? key,
}));

const en = commonEn as Record<string, string>;

describe('the listed delivery methods', () => {
  it('are the three the quote template lists, as a quote stores them', () => {
    expect(DELIVERY_METHODS).toEqual(['SEA', 'AIR', 'ROAD']);
  });

  it('read as Sea, Air and Road in English', () => {
    expect(en['tender.quote.delivery-method-sea']).toBe('Sea');
    expect(en['tender.quote.delivery-method-air']).toBe('Air');
    expect(en['tender.quote.delivery-method-road']).toBe('Road');
  });
});

describe('OMS-REG-PRCM-SRC-07.40 a delivery method other than Sea, Air or Road shows as the supplier wrote it', () => {
  it('reads a listed method in the user’s language', () => {
    expect(deliveryMethodText('SEA')).toBe('Mer');
    expect(deliveryMethodText('AIR')).toBe('Avion');
    expect(deliveryMethodText('ROAD')).toBe('Route');
  });

  it('reads any other method as given', () => {
    expect(deliveryMethodText('Courier')).toBe('Courier');
    expect(deliveryMethodText('Rail and road')).toBe('Rail and road');
  });
});

describe('OMS-REG-PRCM-SRC-08.22 a delivery method typed in the Change quote window is kept as a listed one or as typed', () => {
  it('takes Sea, Air or Road in English in any capitals, with extra spaces', () => {
    expect(deliveryMethodFromText('sea')).toBe('SEA');
    expect(deliveryMethodFromText('  SEA ')).toBe('SEA');
    expect(deliveryMethodFromText('Air')).toBe('AIR');
    expect(deliveryMethodFromText('rOaD')).toBe('ROAD');
  });

  it('takes Sea, Air or Road in the user’s language', () => {
    expect(deliveryMethodFromText('mer')).toBe('SEA');
    expect(deliveryMethodFromText(' AVION ')).toBe('AIR');
    expect(deliveryMethodFromText('Route')).toBe('ROAD');
  });

  it('takes a listed method as it reads, so a quote opened unchanged stays as it was', () => {
    for (const method of DELIVERY_METHODS)
      expect(deliveryMethodFromText(deliveryMethodText(method))).toBe(method);
  });

  it('keeps any other method as typed, trimmed', () => {
    expect(deliveryMethodFromText('Courier')).toBe('Courier');
    expect(deliveryMethodFromText('  Courier  ')).toBe('Courier');
    expect(deliveryMethodFromText('Sea freight')).toBe('Sea freight');
  });

  it('keeps the spaces inside another method as typed', () => {
    expect(deliveryMethodFromText('Rail  and road')).toBe('Rail  and road');
  });
});
