import { describe, expect, it } from 'vitest';
import {
  showPrintViaUsbRow,
  showCentralSyncControls,
  showOwnSyncSettings,
  visibleSections,
} from './sectionVisibility';

const nonAdmin = { serverAdmin: false, centralServer: false };
const adminRemote = { serverAdmin: true, centralServer: false };
const adminCentral = { serverAdmin: true, centralServer: true };
const nonAdminCentral = { serverAdmin: false, centralServer: true };

// OMS-REG-SET-01.14, -02.11, -03.14, -05.20, -05.56 — Section visibility by
// permission: a signed-in non-Server-Admin sees Display settings (language and
// dark mode) and all of Devices; Synchronisation, Appearance, Support and
// Configuration are not shown.
describe('section visibility by permission (SET-01.14, -02.11, -03.14, -05.20, -05.56)', () => {
  it('shows only Display settings and Devices to a non-Server-Admin', () => {
    expect(visibleSections(nonAdmin)).toEqual(['display-settings', 'devices']);
  });

  it('shows Appearance (custom theme and logo) only to a Server Admin', () => {
    expect(visibleSections(nonAdmin)).not.toContain('appearance');
    expect(visibleSections(nonAdminCentral)).not.toContain('appearance');
    expect(visibleSections(adminRemote)).toContain('appearance');
  });

  it('shows Synchronisation, Appearance and Support to a Server Admin', () => {
    expect(visibleSections(adminRemote)).toEqual([
      'display-settings',
      'synchronisation',
      'appearance',
      'support',
      'devices',
    ]);
  });

  it('keeps the fixed section order with Configuration, then Health Supply Hub, last', () => {
    expect(visibleSections(adminCentral)).toEqual([
      'display-settings',
      'synchronisation',
      'appearance',
      'support',
      'devices',
      'configuration',
      'health-supply-hub',
    ]);
  });
});

// OMS-REG-SET-05.24 — Configuration requires central server, not just Server
// Admin: neither alone is enough.
describe('Configuration requires central server AND Server Admin (SET-05.24)', () => {
  it('is hidden from a Server Admin on a non-central server', () => {
    expect(visibleSections(adminRemote)).not.toContain('configuration');
  });

  it('is hidden from a non-admin on the central server', () => {
    expect(visibleSections(nonAdminCentral)).not.toContain('configuration');
  });

  it('is shown to a Server Admin on the central server', () => {
    expect(visibleSections(adminCentral)).toContain('configuration');
  });
});

// OMS-REG-SET-05.56 — the barcode-scanner half of Devices is for any
// signed-in user: Devices is visible to a non-admin, and nothing inside it is
// permission-gated any more (DevicesSection renders the scanner group
// unconditionally — there is no scanner gate left to call).
describe('barcode-scanner rows are for any signed-in user (SET-05.56)', () => {
  it('shows Devices — scanner included — to a non-Server-Admin', () => {
    expect(visibleSections(nonAdmin)).toContain('devices');
  });
});

// OMS-REG-SET-05.41 — the Print via USB row is absent on Android, while the
// network address, port and label-size fields remain. Platform-gated, not
// permission-gated, so a non-admin still sees Devices itself.
describe('the Print via USB row is desktop-only (SET-05.41)', () => {
  it('hides the row on Android while Devices stays visible', () => {
    expect(visibleSections(nonAdmin)).toContain('devices');
    expect(showPrintViaUsbRow(true)).toBe(false);
  });

  it('shows the row everywhere else', () => {
    expect(showPrintViaUsbRow(false)).toBe(true);
  });
});

// Issues #717, #840 — maintenance mode, Pause sync API and Pause processors are
// central controls: only a Server Admin on a central server sees them (the
// server enforces the same on every call).
describe('Central sync controls visibility', () => {
  it('needs both central server and Server Admin', () => {
    expect(showCentralSyncControls(adminCentral)).toBe(true);
    expect(showCentralSyncControls(adminRemote)).toBe(false);
    expect(showCentralSyncControls(nonAdminCentral)).toBe(false);
    expect(showCentralSyncControls(nonAdmin)).toBe(false);
  });
});

// OMS-REG-SET-02.17 — a standalone central syncs with nothing above it, so
// its Synchronisation page has only the switches it serves remote sites with:
// no Pause sync and no connection form.
describe('own sync settings are absent on a standalone central (SET-02.17)', () => {
  it('hides them on a standalone central', () => {
    expect(showOwnSyncSettings(true)).toBe(false);
  });

  it('shows them on a remote site and on a central that syncs with legacy mSupply', () => {
    expect(showOwnSyncSettings(false)).toBe(true);
  });
});

// OMS-REG-PRCM-HSH-01.6 — the Health Supply Hub section has Configuration's
// two conditions: central server and Server Admin.
describe('Health Supply Hub requires central server AND Server Admin (PRCM-HSH-01.6)', () => {
  it('is hidden from a Server Admin on a non-central server', () => {
    expect(visibleSections(adminRemote)).not.toContain('health-supply-hub');
  });

  it('is hidden from a non-admin on the central server', () => {
    expect(visibleSections(nonAdminCentral)).not.toContain('health-supply-hub');
  });

  it('is shown to a Server Admin on the central server', () => {
    expect(visibleSections(adminCentral)).toContain('health-supply-hub');
  });
});
