import { describe, expect, it } from 'vitest';
import {
  asBackdatingParts,
  asBool,
  asNumber,
  buildAutoSaveInput,
  canEditGlobalPreferences,
  filterCatalogue,
  genderLabelKey,
  groupPreferences,
  isAmcExplainerShown,
  offeredPreferences,
  OFFERED_GENDER_OPTIONS,
  preferenceLabelKey,
  selectedGenders,
  toggleGender,
  type GlobalPreference,
} from './globalPreferencesLogic';

// The served catalogue in its live order (probed against a running central
// server — spec/global-preferences/ui-surface.md § S1 › The catalogue).
const pref = (
  key: GlobalPreference['key'],
  valueType: GlobalPreference['valueType'],
  value: unknown = false,
  overridingStores: GlobalPreference['overridingStores'] = null
): GlobalPreference => ({ key, valueType, value, overridingStores });

const CATALOGUE: GlobalPreference[] = [
  pref('allowTrackingOfStockByDonor', 'BOOLEAN'),
  pref('authorisePurchaseOrder', 'BOOLEAN'),
  pref('customTranslationsV2', 'CUSTOM_TRANSLATIONS_V2', {}),
  pref('genderOptions', 'MULTI_CHOICE', [...OFFERED_GENDER_OPTIONS]),
  pref('preventTransfersMonthsBeforeInitialisation', 'INTEGER', 3),
  pref('showContactTracing', 'BOOLEAN'),
  pref('syncRecordsDisplayThreshold', 'INTEGER', 0),
  pref('warningForExcessRequest', 'BOOLEAN'),
  pref('adjustForNumberOfDaysOutOfStock', 'BOOLEAN'),
  pref('daysInMonth', 'FLOAT', 0),
  pref('expiredStockPreventIssue', 'BOOLEAN'),
  pref('expiredStockIssueThreshold', 'INTEGER', 0),
  pref('itemMarginOverridesSupplierMargin', 'BOOLEAN'),
  pref('transferStockToInternalCustomersAtCostPrice', 'BOOLEAN'),
  pref('isGaps', 'BOOLEAN'),
  pref('displayPopulationBasedForecasting', 'BOOLEAN'),
  pref('backdating', 'BACKDATING_DATA', {
    shipmentsEnabled: false,
    inventoryAdjustmentsEnabled: false,
    maxDays: 0,
  }),
  pref('globalLogo', 'IMAGE', ''),
  pref('decimalPlacesForNumbers', 'INTEGER', 2),
  pref('dispensingScreen', 'DISPENSING_SCREEN', 'STANDARD'),
  pref('useUnnamedPatient', 'BOOLEAN'),
  pref('startWithUnnamedPatient', 'BOOLEAN'),
  pref('askForPatientType', 'BOOLEAN'),
];

// Label lookup for filter tests — English labels, as displayed.
const LABELS: Partial<Record<GlobalPreference['key'], string>> = {
  allowTrackingOfStockByDonor: 'Allow tracking of stock by donor',
  authorisePurchaseOrder: 'Authorise purchase orders',
  expiredStockPreventIssue: 'Prevent issuing expired stock',
  expiredStockIssueThreshold: 'Expired stock issue threshold (days)',
  daysInMonth: 'Days in a month',
  adjustForNumberOfDaysOutOfStock: 'Adjust for number of days out of stock',
  backdating: 'Backdating',
};
const labelOf = (preference: GlobalPreference) =>
  LABELS[preference.key] ?? preference.key;
const GROUP_LABELS = {
  'label.procurement': 'Procurement',
  'title.average-monthly-consumption': 'Average monthly consumption',
  'label.expired-stock': 'Expired stock',
  'label.backdating': 'Backdating',
  dispensing: 'Dispensing',
} as const;
const groupLabelOf = (group: { labelKey: keyof typeof GROUP_LABELS }) =>
  GROUP_LABELS[group.labelKey];

describe('the preferences offered (OMS-REG-GPREF-01.43)', () => {
  it('leaves only population-based forecasting out of an independent central', () => {
    expect(offeredPreferences(CATALOGUE, true)).toEqual(
      CATALOGUE.filter(p => p.key !== 'displayPopulationBasedForecasting')
    );
  });

  it('offers every preference on a central with legacy mSupply', () => {
    expect(offeredPreferences(CATALOGUE, false)).toEqual(CATALOGUE);
  });
});

describe('grouping (OMS-REG-GPREF-01.2)', () => {
  it('splits the catalogue into ungrouped rows and the five groups, in served order', () => {
    const { ungrouped, groups } = groupPreferences(CATALOGUE);
    expect(ungrouped.map(p => p.key)).toEqual([
      'allowTrackingOfStockByDonor',
      'customTranslationsV2',
      'genderOptions',
      'preventTransfersMonthsBeforeInitialisation',
      'showContactTracing',
      'syncRecordsDisplayThreshold',
      'warningForExcessRequest',
      'itemMarginOverridesSupplierMargin',
      'transferStockToInternalCustomersAtCostPrice',
      'isGaps',
      'displayPopulationBasedForecasting',
      'globalLogo',
      'decimalPlacesForNumbers',
    ]);
    // Groups ordered by their FIRST member's catalogue position — Procurement
    // first (authorisePurchaseOrder is row 2), then AMC, Expired stock,
    // Backdating (as observed live).
    expect(groups.map(g => g.labelKey)).toEqual([
      'label.procurement',
      'title.average-monthly-consumption',
      'label.expired-stock',
      'label.backdating',
      'dispensing',
    ]);
    // OMS-REG-GPREF-01.36: the four dispensing preferences, in served order.
    expect(
      groups.find(g => g.labelKey === 'dispensing')?.members.map(m => m.key)
    ).toEqual([
      'dispensingScreen',
      'useUnnamedPatient',
      'startWithUnnamedPatient',
      'askForPatientType',
    ]);
    // Members keep catalogue order, not config order.
    expect(
      groups
        .find(g => g.labelKey === 'title.average-monthly-consumption')
        ?.members.map(m => m.key)
    ).toEqual(['adjustForNumberOfDaysOutOfStock', 'daysInMonth']);
  });
});

describe('filter (OMS-REG-GPREF-01.4/.5/.6)', () => {
  // The filter mechanics are the shared catalogue helper's (domain/preferences
  // tests); this pins them to this page's groups and labels.
  const grouped = groupPreferences(CATALOGUE);

  it('a member match keeps the whole group (.5); no match leaves nothing (.6); clearing restores everything (.4)', () => {
    const filtered = filterCatalogue(
      grouped,
      labelOf,
      groupLabelOf,
      'issue threshold'
    );
    expect(filtered.ungrouped).toEqual([]);
    expect(filtered.groups.map(g => g.labelKey)).toEqual([
      'label.expired-stock',
    ]);
    expect(filtered.groups[0]?.members).toHaveLength(2);

    const none = filterCatalogue(grouped, labelOf, groupLabelOf, 'zzzqqq');
    expect(none.ungrouped).toEqual([]);
    expect(none.groups).toEqual([]);

    const all = filterCatalogue(grouped, labelOf, groupLabelOf, '');
    expect(all.ungrouped).toHaveLength(13);
    expect(all.groups).toHaveLength(5);
  });
});

describe('AMC explainer (OMS-REG-GPREF-01.7)', () => {
  const members = groupPreferences(CATALOGUE).groups.find(
    g => g.labelKey === 'title.average-monthly-consumption'
  )!.members;

  it('is hidden while both AMC preferences are inactive', () => {
    expect(isAmcExplainerShown(members, p => p.value)).toBe(false);
  });

  it('shows when the adjustment is on, or days-in-a-month is above zero', () => {
    expect(
      isAmcExplainerShown(members, p =>
        p.key === 'adjustForNumberOfDaysOutOfStock' ? true : p.value
      )
    ).toBe(true);
    expect(
      isAmcExplainerShown(members, p =>
        p.key === 'daysInMonth' ? 30.5 : p.value
      )
    ).toBe(true);
  });
});

describe('auto-save input (OMS-REG-GPREF-01.8/.9)', () => {
  it('builds a one-field input per changed preference', () => {
    expect(buildAutoSaveInput('showContactTracing', true)).toEqual({
      showContactTracing: true,
    });
    expect(buildAutoSaveInput('daysInMonth', 30.5)).toEqual({
      daysInMonth: 30.5,
    });
    expect(
      buildAutoSaveInput('preventTransfersMonthsBeforeInitialisation', 6)
    ).toEqual({ preventTransfersMonthsBeforeInitialisation: 6 });
    expect(buildAutoSaveInput('decimalPlacesForNumbers', 3)).toEqual({
      decimalPlacesForNumbers: 3,
    });
  });

  it('coerces wrong-typed values to the kind’s zero', () => {
    expect(buildAutoSaveInput('isGaps', 'yes')).toEqual({ isGaps: false });
    expect(buildAutoSaveInput('syncRecordsDisplayThreshold', 'x')).toEqual({
      syncRecordsDisplayThreshold: 0,
    });
  });

  it('OMS-REG-GPREF-01.37: saves the dispensing screen as the word the wire takes, Standard unless Simple', () => {
    expect(buildAutoSaveInput('dispensingScreen', 'SIMPLE')).toEqual({
      dispensingScreen: 'SIMPLE',
    });
    expect(buildAutoSaveInput('dispensingScreen', 'STANDARD')).toEqual({
      dispensingScreen: 'STANDARD',
    });
    expect(buildAutoSaveInput('dispensingScreen', null)).toEqual({
      dispensingScreen: 'STANDARD',
    });
    expect(buildAutoSaveInput('useUnnamedPatient', true)).toEqual({
      useUnnamedPatient: true,
    });
  });

  it('never auto-saves the translations editor’s preference (its own save path)', () => {
    expect(buildAutoSaveInput('customTranslationsV2', {})).toBeUndefined();
  });
});

describe('gender choice (OMS-REG-GPREF-01.12)', () => {
  it('offers the seven base genders with derived label keys', () => {
    expect(OFFERED_GENDER_OPTIONS).toHaveLength(7);
    expect(genderLabelKey('TRANSGENDER_FEMALE')).toBe(
      'gender.transgender-female'
    );
  });

  it('toggling rebuilds the selection in display order', () => {
    expect(toggleGender(['MALE', 'FEMALE'], 'UNKNOWN', true)).toEqual([
      'FEMALE',
      'MALE',
      'UNKNOWN',
    ]);
    expect(toggleGender(['FEMALE', 'MALE'], 'MALE', false)).toEqual(['FEMALE']);
  });

  it('permits an empty selection — no minimum enforced (rules § Editing)', () => {
    expect(toggleGender(['FEMALE'], 'FEMALE', false)).toEqual([]);
  });

  it('preserves unoffered stored members rather than silently dropping them', () => {
    const stored = ['FEMALE', 'TRANSGENDER_MALE_HORMONE'];
    expect(toggleGender(stored, 'MALE', true)).toEqual([
      'FEMALE',
      'MALE',
      'TRANSGENDER_MALE_HORMONE',
    ]);
    expect(selectedGenders(stored)).toEqual(['FEMALE']);
  });
});

describe('backdating composite (OMS-REG-GPREF-01.13)', () => {
  it('reads the three parts defensively and saves the whole value', () => {
    expect(asBackdatingParts({ shipmentsEnabled: true, maxDays: 30 })).toEqual({
      shipmentsEnabled: true,
      inventoryAdjustmentsEnabled: false,
      maxDays: 30,
    });
    expect(
      buildAutoSaveInput('backdating', {
        shipmentsEnabled: true,
        inventoryAdjustmentsEnabled: false,
        maxDays: 30,
      })
    ).toEqual({
      backdating: {
        shipmentsEnabled: true,
        inventoryAdjustmentsEnabled: false,
        maxDays: 30,
      },
    });
  });
});

describe('editability gate (OMS-REG-GPREF-01.14)', () => {
  it('requires the central server and the central-data permission together', () => {
    expect(
      canEditGlobalPreferences({
        canEditCentralData: true,
        isCentralServer: true,
      })
    ).toBe(true);
    expect(
      canEditGlobalPreferences({
        canEditCentralData: true,
        isCentralServer: false,
      })
    ).toBe(false);
    expect(
      canEditGlobalPreferences({
        canEditCentralData: false,
        isCentralServer: true,
      })
    ).toBe(false);
  });
});

describe('value coercions and labels (OMS-REG-GPREF-01.1)', () => {
  it('fabricated defaults read as the kind’s zero', () => {
    expect(asBool(undefined)).toBe(false);
    expect(asNumber(undefined)).toBe(0);
    expect(asNumber(3)).toBe(3);
  });

  it('the v2 translations row reuses the legacy label key (ui-surface § S1 row 3)', () => {
    expect(preferenceLabelKey('customTranslationsV2')).toBe(
      'preference.customTranslations'
    );
    expect(preferenceLabelKey('isGaps')).toBe('preference.isGaps');
  });
});
