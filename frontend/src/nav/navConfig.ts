// The navigation destination registry (spec/navigation › behaviours — the
// registry tables there are the source of truth this file transcribes). One
// source: the left menu renders from it, the router generates a route per
// destination from it, and the command palette lists every destination in it
// (D107 — `cmdkKey` only renames a row, it never decides whether there is one).
//
// Paths are relative to the store root (/{storeId}). An entry with `children`
// is a section: a menu heading, not a place, so it gets no route
// (spec/navigation § sections are headings).
//
// Home's path is the EMPTY string, which is not a special case but the literal
// reading of the line above: Home IS the store root, so its store-relative path
// is nothing. The brand mark has always gone there, so giving the menu entry
// the same target is what stops one screen from having two URLs.
//
// Labels are i18n keys, not English (kdd/type-safety: LocaleKey is derived from
// the catalog, so a typo or an un-added key stops compiling); each key is the
// one spec/navigation cites from the reference app's call sites. Every renderer
// that shows a destination — MenuBar, Breadcrumb, EntryPage title, the command
// palette — resolves the key with t() at render time, so every surface
// re-translates on a language switch.

import type { LocaleKey } from '../intl';
import type { UserPermission } from '../store/storeContext';

/**
 * The capability-gate vocabulary (spec/navigation › the gate vocabulary). A
 * gate names a condition of the STORE, DEPLOYMENT, or SERVER — when it fails,
 * the function isn't available here at all, so the destination is absent from
 * every surface and its route is unreachable (D70). Contrast `permission`
 * below. The runtime predicate for each name lives in navGates (this file
 * stays a plain declarative tree).
 */
export type NavCapability =
  | 'dispensary'
  | 'programModule'
  | 'vaccineModule'
  | 'central'
  | 'centralAdmin'
  | 'standaloneCentralAdmin';

export type NavItem = {
  labelKey: LocaleKey;
  path: string;
  children?: NavItem[];
  /**
   * Capability gate (spec/navigation › capability gates). A section's gate
   * applies to all its children; a child's gate composes with its section's
   * (Programs › Immunizations = central AND vaccineModule). Absent = always
   * available.
   */
  gate?: NavCapability;
  /**
   * The user permission the destination's primary read requires
   * (spec/navigation › permission gates, values per its contract). Failing it
   * withholds the entry for that user — absent from menu and palette — but
   * differs at the URL: where a capability-gated route redirects, this one
   * stays as typed and shows a no-permission notice in place of the screen,
   * with no dialog (D94). The server stays the real guard.
   */
  permission?: UserPermission;
  /**
   * Marks a SUPPORTING destination — reference data in service of other
   * destinations' workflow, carrying no query permission of its own
   * (spec/navigation › supporting destinations). Offered only while at least
   * one destination it supports (a principal) is offered: `true` names every
   * non-supporting sibling in its section; a path list names exactly those
   * destinations (Clinicians lists the records a clinician appears on, so a
   * Patients-only user is not offered it). The derived gate is evaluated in
   * navGates, like the others.
   */
  supporting?: true | string[];
  /**
   * OVERRIDE for the command palette's name, complete with its "Go to:" prefix
   * (spec/keyboard ui-surface S1 § Action names).
   *
   * ABSENCE IS THE NORM: every destination is in the palette, named "Go to:"
   * plus its own `labelKey` — so a destination added here (a plugin-contributed
   * page included) is browsable with no second registration to remember, which
   * is the whole point of the palette deriving from this file (D107). Set this
   * only where the menu's label does not stand up outside the menu, which is
   * where the menu's column supplies context the palette row lacks: "Stock"
   * under Inventory reads as "View Stock", "Equipment" under Cold chain needs
   * saying, and Manage's "Reports" would otherwise be a second row identical to
   * the top-level one.
   */
  cmdkKey?: LocaleKey;
};

export const navConfig: NavItem[] = [
  // Home — the store root itself (see the empty-path note above). `label.home`
  // is the key the brand mark's accessible name already used, so the logo and
  // the menu entry name one destination with one word. Every surface that
  // shows it (menu, palette, breadcrumb, tab title) reads this one key.
  { labelKey: 'label.home', path: '' },
  {
    labelKey: 'replenishment',
    path: 'replenishment',
    children: [
      {
        labelKey: 'procurements',
        path: 'replenishment/procurement',
        gate: 'central',
        permission: 'TENDER_QUERY',
      },
      {
        labelKey: 'purchase-order',
        path: 'replenishment/purchase-order',
        permission: 'PURCHASE_ORDER_QUERY',
      },
      {
        labelKey: 'internal-order',
        path: 'replenishment/internal-order',
        permission: 'REQUISITION_QUERY',
      },
      {
        labelKey: 'inbound-shipment',
        path: 'replenishment/inbound-shipment',
        permission: 'INBOUND_SHIPMENT_QUERY',
      },
      {
        labelKey: 'supplier-returns',
        path: 'replenishment/supplier-return',
        permission: 'SUPPLIER_RETURN_QUERY',
      },
      {
        labelKey: 'r-and-r-forms',
        path: 'replenishment/r-and-r-forms',
        gate: 'programModule',
        permission: 'RNR_FORM_QUERY',
      },
      {
        labelKey: 'suppliers',
        path: 'replenishment/suppliers',
        supporting: true,
      },
    ],
  },
  {
    labelKey: 'inventory',
    path: 'inventory',
    children: [
      {
        labelKey: 'stock',
        path: 'inventory/stock',
        permission: 'STOCK_LINE_QUERY',
        cmdkKey: 'cmdk.goto-stock',
      },
      {
        labelKey: 'locations',
        path: 'inventory/locations',
        supporting: true,
      },
      {
        labelKey: 'stocktakes',
        path: 'inventory/stocktakes',
        permission: 'STOCKTAKE_QUERY',
      },
      {
        labelKey: 'stock-movement',
        path: 'inventory/stock-movement',
        permission: 'STOCK_LINE_QUERY',
      },
    ],
  },
  {
    labelKey: 'distribution',
    path: 'distribution',
    children: [
      {
        labelKey: 'customer-requisition',
        path: 'distribution/customer-requisition',
        permission: 'REQUISITION_QUERY',
        cmdkKey: 'cmdk.goto-customer-requisition',
      },
      {
        labelKey: 'outbound-shipment',
        path: 'distribution/outbound-shipment',
        permission: 'OUTBOUND_SHIPMENT_QUERY',
      },
      {
        labelKey: 'customer-returns',
        path: 'distribution/customer-return',
        permission: 'CUSTOMER_RETURN_QUERY',
      },
      {
        labelKey: 'customers',
        path: 'distribution/customers',
        supporting: true,
      },
    ],
  },
  {
    labelKey: 'dispensary',
    path: 'dispensary',
    gate: 'dispensary',
    children: [
      {
        labelKey: 'patients',
        path: 'dispensary/patients',
        permission: 'PATIENT_QUERY',
      },
      {
        // "Prescriptions" — the PRESCRIBER's record, upstream of dispensing
        // (spec/prescription-requests). Offered to whoever holds its read, like
        // every other destination: a clinic user granted this and little else
        // simply sees this, which is what the old prescriber MODE arranged with
        // a second registry (D94).
        labelKey: 'prescriptions',
        path: 'dispensary/prescription-request',
        permission: 'PRESCRIPTION_REQUEST_QUERY',
      },
      {
        // The dispensing vertical, relabelled "Dispensing" and moved onto a
        // matching path (issue #551; the old segment redirects, see App.tsx).
        // Its spec folder keeps the old `prescriptions/` name —
        // "Prescriptions" now names the prescriber's side above.
        labelKey: 'dispensing',
        path: 'dispensary/dispensing',
        permission: 'PRESCRIPTION_QUERY',
      },
      {
        labelKey: 'encounter',
        path: 'dispensary/encounter',
        gate: 'programModule',
      },
      {
        labelKey: 'clinicians',
        path: 'dispensary/clinicians',
        // The records a clinician appears on — NOT patients, so a
        // patients-only user is not offered the clinician register
        // (spec/navigation › supporting destinations).
        supporting: [
          'dispensary/prescription-request',
          'dispensary/dispensing',
          'dispensary/encounter',
        ],
      },
    ],
  },
  {
    labelKey: 'cold-chain',
    path: 'cold-chain',
    gate: 'vaccineModule',
    children: [
      {
        labelKey: 'equipment',
        path: 'cold-chain/equipment',
        permission: 'ASSET_QUERY',
        cmdkKey: 'cmdk.goto-cold-chain-equipment',
      },
      {
        labelKey: 'monitoring',
        path: 'cold-chain/monitoring',
        permission: 'SENSOR_QUERY',
        cmdkKey: 'cmdk.goto-cold-chain-monitoring',
      },
      {
        labelKey: 'sensors',
        path: 'cold-chain/sensors',
        permission: 'SENSOR_QUERY',
      },
    ],
  },
  {
    labelKey: 'programs',
    path: 'programs',
    gate: 'central',
    children: [
      {
        labelKey: 'label.programs-immunisations',
        path: 'programs/immunisations',
        gate: 'vaccineModule',
      },
    ],
  },
  {
    labelKey: 'catalogue',
    path: 'catalogue',
    children: [
      {
        labelKey: 'assets',
        path: 'catalogue/assets',
        permission: 'ASSET_QUERY',
      },
      {
        labelKey: 'items',
        path: 'catalogue/items',
      },
      {
        labelKey: 'master-lists',
        path: 'catalogue/master-lists',
      },
    ],
  },
  {
    labelKey: 'manage',
    path: 'manage',
    gate: 'central',
    children: [
      { labelKey: 'stores', path: 'manage/stores' },
      {
        labelKey: 'indicators-demographics',
        path: 'manage/indicators-demographics',
        gate: 'vaccineModule',
      },
      {
        labelKey: 'global-preferences',
        path: 'manage/global-preferences',
      },
      {
        // The same register as Cold chain › Equipment, unscoped by store — so
        // it takes the same read permission. Without it the entry offers a
        // real screen to a user whose first query the server refuses.
        labelKey: 'manage-equipment',
        path: 'manage/equipment',
        gate: 'vaccineModule',
        permission: 'ASSET_QUERY',
      },
      { labelKey: 'label.activities', path: 'manage/campaigns' },
      {
        labelKey: 'custom-fields',
        path: 'manage/custom-fields',
        gate: 'centralAdmin',
      },
      { labelKey: 'sites', path: 'manage/sites', gate: 'centralAdmin' },
      {
        labelKey: 'central-data',
        path: 'manage/central-data',
        gate: 'standaloneCentralAdmin',
      },
      {
        labelKey: 'reports',
        path: 'manage/reports',
        gate: 'centralAdmin',
        // Shares `labelKey` with the top-level Reports destination, and a
        // server admin is offered both — two identical palette rows going to
        // different screens. The menu's column tells them apart; the palette
        // needs the name to.
        cmdkKey: 'cmdk.goto-manage-reports',
      },
      {
        labelKey: 'sync-message',
        path: 'manage/sync-message',
        gate: 'centralAdmin',
      },
      { labelKey: 'plugins', path: 'manage/plugins', gate: 'centralAdmin' },
      {
        labelKey: 'help-documents',
        path: 'manage/help-documents',
        gate: 'centralAdmin',
      },
    ],
  },
  {
    labelKey: 'reports',
    path: 'reports',
    permission: 'REPORT',
  },
  { labelKey: 'settings', path: 'settings' },
  { labelKey: 'help', path: 'help' },
];

// Every destination — sections' children and childless top-level entries —
// used to generate one route each.
export const flattenNav = (config: NavItem[]): NavItem[] =>
  config.flatMap(item => item.children ?? [item]);

export const navDestinations: NavItem[] = flattenNav(navConfig);

export const navSections: NavItem[] = navConfig.filter(item => item.children);

// Home's pre-move address (CK-1.7 moved Home to the store root): App.tsx keeps
// a redirect route for it, OUTSIDE the registry. Declared here, beside the
// registry, because the plugin validation gate reserves the host's whole
// address space (validate.ts HOST_RESERVED_PATHS) — a literal in either file
// alone would let the two drift and hand a plugin a path the router owns.
export const DASHBOARD_LEGACY_PATH = 'dashboard';

// The dispensing vertical's pre-#551 address, for the same reason: it was
// relabelled "Dispensing" and its path moved with the label, leaving App.tsx a
// redirect route for the old segment — the list and every detail beneath it —
// outside the registry, and so outside what the registry reserves.
export const DISPENSING_LEGACY_PATH = 'dispensary/prescription';

// The trail from the top-level section down to a destination, root first — the
// breadcrumb a page shows (e.g. 'inventory/stocktakes' → [Inventory,
// Stocktakes]). A top-level destination is its own single-crumb trail; an
// unknown path has none.
export const trailIn = (config: NavItem[], path: string): NavItem[] => {
  for (const section of config) {
    if (section.path === path) return [section];
    const child = section.children?.find(entry => entry.path === path);
    if (child) return [section, child];
  }
  return [];
};

export const navTrail = (path: string): NavItem[] => trailIn(navConfig, path);
