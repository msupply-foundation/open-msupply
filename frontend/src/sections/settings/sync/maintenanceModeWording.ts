import type { LocaleKey } from '@/intl';

/*
 * What maintenance mode says about itself (spec/settings/rules.md
 * § Synchronisation). On a server that syncs with legacy mSupply central the
 * mode exists to integrate that sync, so its wording says how. A standalone
 * central has no sync of its own, no sync modal and nothing to integrate, so
 * its wording names only what the mode does there (OMS-REG-SET-02.18).
 */
export const maintenanceModeWording = (
  ownSync: boolean
): { info: LocaleKey; on: LocaleKey } =>
  ownSync
    ? {
        info: 'label.maintenance-mode-info',
        on: 'messages.maintenance-mode-on',
      }
    : {
        info: 'label.maintenance-mode-info-standalone',
        on: 'messages.maintenance-mode-on-standalone',
      };
