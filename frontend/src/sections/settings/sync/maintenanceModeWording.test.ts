import { describe, expect, it } from 'vitest';
import commonEn from '@/intl/locales/en/common.json';
import { maintenanceModeWording } from './maintenanceModeWording';

const english = (key: string): string =>
  (commonEn as Record<string, string>)[key] ?? '';

// OMS-REG-SET-02.18 — on a standalone central, maintenance mode's info and
// its on-alert never send the admin to the sync modal or talk about
// integrating a sync: there is neither.
describe('maintenance mode wording (SET-02.18)', () => {
  it('says nothing about the sync modal or integrating on a standalone central', () => {
    const { info, on } = maintenanceModeWording(false);
    for (const text of [english(info), english(on)]) {
      expect(text).not.toBe('');
      expect(text).not.toMatch(/sync modal/i);
      expect(text).not.toMatch(/integrat/i);
    }
  });

  it('keeps the integration guidance where the server syncs with legacy central', () => {
    const { info, on } = maintenanceModeWording(true);
    expect(english(on)).toMatch(/sync modal/i);
    expect(english(info)).toMatch(/sync modal/i);
  });
});
