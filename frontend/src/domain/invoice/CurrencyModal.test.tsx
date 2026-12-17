import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The change-currency modal both shipment side panels host (#2831): choosing a
 * currency fills in that currency's rate, which the user can still change
 * before saving. The library components are stand-ins that keep their props,
 * so the test acts through the select's and the rate field's callbacks and
 * reads what the rate field shows and what Save sends.
 */

interface ButtonProps {
  onClick: () => void;
  'data-testid'?: string;
}

const shown: {
  chooseCurrency?: (id: string) => void;
  rate?: () => number;
  typeRate?: (value: number | null) => void;
  buttons: ButtonProps[];
} = { buttons: [] };

vi.mock('@/ui/elements/feedback/Dialog', () => ({
  Dialog: (p: { children: unknown; actions: unknown }) => [
    p.children,
    p.actions,
  ],
}));
vi.mock('@/ui/elements/feedback/Alert', () => ({ Alert: () => 'alert' }));
vi.mock('@/ui/elements/feedback/Spinner', () => ({ Spinner: () => 'spinner' }));
vi.mock('@/ui/elements/selectors/Select', () => ({
  Select: (p: { onValueChange: (id: string) => void }) => {
    shown.chooseCurrency = p.onValueChange;
    return 'select';
  },
}));
vi.mock('@/ui/elements/inputs/NumberField', () => ({
  NumberField: (p: {
    value: number;
    onChange: (value: number | null) => void;
  }) => {
    shown.rate = () => p.value;
    shown.typeRate = p.onChange;
    return 'rate';
  },
}));
vi.mock('@/ui/elements/buttons/StandardButtons', () => ({
  CancelButton: (p: ButtonProps) => {
    shown.buttons.push(p);
    return 'cancel';
  },
  DialogSaveButton: (p: ButtonProps) => {
    shown.buttons.push(p);
    return 'save';
  },
}));
vi.mock('@/intl', () => ({ t: (key: string) => key }));

const CURRENCIES = [
  { id: 'xof', code: 'XOF', rate: 1, isHomeCurrency: true },
  { id: 'usd', code: 'USD', rate: 600, isHomeCurrency: false },
  { id: 'eur', code: 'EUR', rate: 655.957, isHomeCurrency: false },
];
vi.mock('@/domain/currency', () => ({
  currenciesResource: {
    noSuspense: () => CURRENCIES,
    loading: () => false,
  },
  currencyLabel: (c: { code: string }) => c.code,
}));

import { CurrencyModal } from './CurrencyModal';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  shown.buttons = [];
  delete shown.chooseCurrency;
  delete shown.rate;
  delete shown.typeRate;
});

const open = (initialCurrencyId: string, initialRate: number) => {
  const save = vi.fn(async () => ({ kind: 'saved' as const }));
  createRoot(d => {
    dispose = d;
    return CurrencyModal({
      open: true,
      onClose: () => {},
      initialCurrencyId,
      initialRate,
      save,
    });
  });
  const clickSave = () =>
    shown.buttons.find(b => b['data-testid'] === 'dialog-button-ok')!.onClick();
  return { save, clickSave };
};

describe('choosing a currency fills in its rate (#2831)', () => {
  it("opens on the shipment's own currency and rate", () => {
    open('usd', 590);
    expect(shown.rate?.()).toBe(590);
  });

  it("replaces the old currency's rate with the chosen one's", () => {
    const { save, clickSave } = open('xof', 1);
    shown.chooseCurrency?.('usd');
    expect(shown.rate?.()).toBe(600);
    clickSave();
    expect(save).toHaveBeenCalledWith({ currencyId: 'usd', currencyRate: 600 });
  });

  it('follows each change of currency, back to the home currency at 1', () => {
    open('xof', 1);
    shown.chooseCurrency?.('eur');
    expect(shown.rate?.()).toBe(655.957);
    shown.chooseCurrency?.('xof');
    expect(shown.rate?.()).toBe(1);
  });

  it('saves a rate typed after choosing the currency', () => {
    const { save, clickSave } = open('xof', 1);
    shown.chooseCurrency?.('usd');
    shown.typeRate?.(610);
    clickSave();
    expect(save).toHaveBeenCalledWith({ currencyId: 'usd', currencyRate: 610 });
  });
});
