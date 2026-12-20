import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

/*
 * The change-currency modal under the post-sync refresh (OMS-REG-SYNC-03.32):
 * a completed sync run refetches the currencies cache, and a refetch that
 * returns the same currencies must change nothing on screen. The modal gates
 * its fields on the cache's `loading()`, so if a refetch read as loading the
 * rate field would be torn down and rebuilt, and the user typing a rate would
 * lose focus. The cache here is the real store-scoped helper over a fetcher
 * that hands back an equal but fresh list each time, as a real response does;
 * the library components are stand-ins that count how often they mount.
 */

const mounts = vi.hoisted(() => ({ spinner: 0, select: 0, rate: 0 }));
const fetches = vi.hoisted(() => ({ count: 0 }));

vi.mock('@/ui/elements/feedback/Dialog', () => ({
  Dialog: (p: { children: unknown; actions: unknown }) => [
    p.children,
    p.actions,
  ],
}));
vi.mock('@/ui/elements/feedback/Alert', () => ({ Alert: () => 'alert' }));
vi.mock('@/ui/elements/feedback/Spinner', () => ({
  Spinner: () => {
    mounts.spinner++;
    return 'spinner';
  },
}));
vi.mock('@/ui/elements/selectors/Select', () => ({
  Select: () => {
    mounts.select++;
    return 'select';
  },
}));
vi.mock('@/ui/elements/inputs/NumberField', () => ({
  NumberField: () => {
    mounts.rate++;
    return 'rate';
  },
}));
vi.mock('@/ui/elements/buttons/StandardButtons', () => ({
  CancelButton: () => 'cancel',
  DialogSaveButton: () => 'save',
}));
vi.mock('@/intl', () => ({ t: (key: string) => key }));
vi.mock('@/domain/currency', async () => {
  const { createStoreScopedResource } =
    await import('@/api/storeScopedResource');
  return {
    currenciesResource: createStoreScopedResource(
      () => 'store-1',
      async () => {
        fetches.count++;
        return [
          { id: 'xof', code: 'XOF', rate: 1, isHomeCurrency: true },
          { id: 'usd', code: 'USD', rate: 600, isHomeCurrency: false },
        ];
      }
    ),
    currencyLabel: (c: { code: string }) => c.code,
  };
});

import { CurrencyModal } from './CurrencyModal';
import { currenciesResource } from '@/domain/currency';

const settle = () => new Promise<void>(r => setTimeout(r));

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

describe('the change-currency modal across a post-sync refetch', () => {
  it('keeps the currency and rate fields mounted, with no spinner, when the refetch returns the same currencies', async () => {
    createRoot(d => {
      dispose = d;
      return CurrencyModal({
        open: true,
        onClose: () => {},
        initialCurrencyId: 'usd',
        initialRate: 600,
        save: async () => ({ kind: 'saved' as const }),
      });
    });
    await settle();
    // First load: the spinner once, then the fields once.
    expect(mounts).toEqual({ spinner: 1, select: 1, rate: 1 });

    currenciesResource.invalidate();
    await settle();

    expect(fetches.count).toBe(2);
    expect(mounts).toEqual({ spinner: 1, select: 1, rate: 1 });
  });
});
