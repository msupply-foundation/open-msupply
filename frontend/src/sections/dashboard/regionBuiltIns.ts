import {
  DASHBOARD_IDS,
  type DashboardPanelId,
  type RegionBuiltIn,
} from './regions';
import type { UserPermission } from '@/store/storeContext';
import type { DashboardGates } from './dashboardGates';

/*
 * The built-ins each dashboard region contains, in RENDER order, with the gate
 * that currently hides each one — a preference, a read permission, or (for a
 * widget) every one of its panels being hidden
 * (spec/dashboard/ui-surface.md § S3).
 *
 * `mergeRegion` needs exactly this to resolve a contribution's anchor: the
 * sibling ids in the order the page renders them, and which of them are hidden
 * (a hidden built-in is not rendered, but its id still exists — anchoring to it
 * falls to the region end with a diagnostic, not silently to position zero).
 *
 * It is a second statement of the page's structure, so it is guarded two ways:
 * every published id must appear in exactly one region here
 * (regionBuiltIns.test), and the ids themselves come from `DASHBOARD_IDS`,
 * never from literals.
 */

const ids = DASHBOARD_IDS;

/** Whether the user can read each built-in panel's counts, by published id. */
export type PanelVisibility = Readonly<Record<DashboardPanelId, boolean>>;

/**
 * The ONE statement of whether the user can read a built-in panel's counts:
 * the permission its counts need, AND its store gate where it has one
 * (rules.md § permission gates, § display gates). Each count resource's
 * fetch and whether a widget renders read this, so they cannot drift. Whether
 * a panel itself is on screen also needs `panelOffered` below: a panel the
 * store offers but the user can't read still renders, as "No permission",
 * inside a widget that renders.
 *
 * Each panel names its own permission here rather than through a parallel
 * vocabulary of count families — the panel is what a user sees, and the
 * permission is one of the two conditions deciding whether they see it. Two
 * permissions serve two panels each, which is a fact about the server's
 * resources and reads fine stated twice.
 *
 * `can` is the permission predicate (the reactive `hasPermission`) and
 * `dispensary` the store's mode; both are passed in, so this stays pure and
 * unit-testable. Exhaustive over `DashboardPanelId` — a panel added to the
 * registry does not compile until its rule is stated here.
 */
export const panelVisibility = (
  can: (permission: UserPermission) => boolean,
  dispensary: boolean
): PanelVisibility => ({
  [ids.replenishment.inbound.id]: can('INBOUND_SHIPMENT_QUERY'),
  [ids.replenishment.inboundExternal.id]: can(
    'INBOUND_SHIPMENT_EXTERNAL_QUERY'
  ),
  // Both requisition panels ride RequisitionQuery — the contract's wire trap:
  // the server's resource is named RequisitionStats, the permission it checks
  // is RequisitionQuery.
  [ids.replenishment.internalOrder.id]: can('REQUISITION_QUERY'),
  [ids.distribution.shipments.id]: can('OUTBOUND_SHIPMENT_QUERY'),
  [ids.distribution.customerRequisition.id]: can('REQUISITION_QUERY'),
  // One permission, two panels: `stockCounts` and `itemCounts` authorise
  // against the same StockCount resource.
  [ids.inventory.expiringStock.id]: can('STOCK_LINE_QUERY'),
  [ids.inventory.stockLevels.id]: can('STOCK_LINE_QUERY'),
  // The permission alone would offer a widget whose links lead into a section
  // a non-dispensary store does not have.
  [ids.prescriptions.requests.id]:
    can('PRESCRIPTION_REQUEST_QUERY') && dispensary,
});

/**
 * Whether each built-in panel belongs on THIS user's dashboard in this store
 * at all, before asking whether they can read its counts. The Prescriptions
 * panel needs a dispensary store. The External inbound panel needs its own
 * read: it is the purchase-order-linked slice of inbound shipments, which most
 * stores never use, so a user without that read has no use for being told
 * about it (OMS-REG-DB-01.36). Every other panel is offered everywhere.
 *
 * The split from `panelVisibility` is what tells the two reasons a panel is
 * missing apart (rules.md § permission gates): a panel that isn't offered is
 * simply not part of this dashboard, while a panel that is offered and the
 * user cannot read is either shown as "No permission" (inside a widget that
 * still has a panel to show) or named in the Hidden panels card (when its
 * whole widget is hidden).
 */
export type PanelOffered = Readonly<Record<DashboardPanelId, boolean>>;

export const panelOffered = (
  can: (permission: UserPermission) => boolean,
  dispensary: boolean
): PanelOffered => ({
  [ids.replenishment.inbound.id]: true,
  [ids.replenishment.inboundExternal.id]: can(
    'INBOUND_SHIPMENT_EXTERNAL_QUERY'
  ),
  [ids.replenishment.internalOrder.id]: true,
  [ids.distribution.shipments.id]: true,
  [ids.distribution.customerRequisition.id]: true,
  [ids.inventory.expiringStock.id]: true,
  [ids.inventory.stockLevels.id]: true,
  [ids.prescriptions.requests.id]: dispensary,
});

/** The four built-in widgets, in render order. */
const WIDGET_IDS = [
  ids.replenishment.id,
  ids.distribution.id,
  ids.inventory.id,
  ids.prescriptions.id,
] as const;

/** Each built-in widget's panels, in render order. */
const WIDGET_PANELS: Readonly<Record<string, readonly DashboardPanelId[]>> = {
  [ids.replenishment.id]: [
    ids.replenishment.inbound.id,
    ids.replenishment.inboundExternal.id,
    ids.replenishment.internalOrder.id,
  ],
  [ids.distribution.id]: [
    ids.distribution.shipments.id,
    ids.distribution.customerRequisition.id,
  ],
  [ids.inventory.id]: [
    ids.inventory.expiringStock.id,
    ids.inventory.stockLevels.id,
  ],
  [ids.prescriptions.id]: [ids.prescriptions.requests.id],
};

/**
 * The panels of one widget, in render order.
 *
 * Without `offered`, `hidden` is the panel's own readability — what decides
 * whether its widget renders at all (`widgetShowsPanel`). With it, `hidden`
 * is whether the panel is actually ON SCREEN, which is what an anchoring
 * contribution needs: a panel the store offers but the user cannot read is
 * rendered, as "No permission", whenever its widget renders.
 */
export const panelBuiltIns = (
  widget: string,
  panels: PanelVisibility,
  offered?: PanelOffered
): readonly RegionBuiltIn[] => {
  // A plugin widget's panel region: its built-ins are the plugin's own, which
  // this host module knows nothing about.
  const ownPanels = WIDGET_PANELS[widget] ?? [];
  const widgetRenders = ownPanels.some(id => panels[id]);
  return ownPanels.map(id => ({
    id,
    hidden: !(panels[id] || (offered?.[id] === true && widgetRenders)),
  }));
};

/**
 * A panel the store offers but the user cannot read. Inside a widget that
 * renders, it shows "No permission" in place of its statistics, so the user
 * can see what is there and that they cannot read it (OMS-REG-DB-01.67).
 */
export const panelLacksPermission = (
  id: DashboardPanelId,
  panels: PanelVisibility,
  offered: PanelOffered
): boolean => offered[id] && !panels[id];

/**
 * A widget renders while at least one of its panels does
 * (OMS-REG-DB-01.61) — `hidden` here means hidden by the piece's OWN gates,
 * never by suppression: `applicableSuppressions` reads these flags to decide
 * suppression, so deriving them from suppression would make that circular.
 */
export const widgetShowsPanel = (
  widget: string,
  panels: PanelVisibility
): boolean =>
  panelBuiltIns(widget, panels).some(panel => panel.hidden !== true);

/** The card grid: the four built-in widgets. */
export const widgetBuiltIns = (
  panels: PanelVisibility
): readonly RegionBuiltIn[] =>
  WIDGET_IDS.map(id => ({ id, hidden: !widgetShowsPanel(id, panels) }));

/**
 * The widgets hidden because the user cannot read any of their panels, in
 * render order — the ones the Hidden panels card names (OMS-REG-DB-01.68). A
 * widget whose only panels the store does not offer (Prescriptions outside a
 * dispensary store) is not part of this dashboard, so it is not named.
 */
export const permissionHiddenWidgets = (
  panels: PanelVisibility,
  offered: PanelOffered
): string[] =>
  WIDGET_IDS.filter(
    id =>
      !widgetShowsPanel(id, panels) &&
      WIDGET_PANELS[id].some(panel => offered[panel])
  );

/** The statistics of one panel, in render order. */
export const statBuiltIns = (
  panel: string,
  gates: DashboardGates | undefined
): readonly RegionBuiltIn[] => {
  switch (panel) {
    case ids.replenishment.inbound.id:
      return [
        { id: ids.replenishment.inbound.today },
        { id: ids.replenishment.inbound.thisWeek },
        { id: ids.replenishment.inbound.notDelivered },
      ];
    case ids.replenishment.inboundExternal.id:
      return [
        { id: ids.replenishment.inboundExternal.today },
        { id: ids.replenishment.inboundExternal.thisWeek },
        { id: ids.replenishment.inboundExternal.notDelivered },
      ];
    case ids.replenishment.internalOrder.id:
      return [{ id: ids.replenishment.internalOrder.draft }];
    case ids.distribution.shipments.id:
      return [{ id: ids.distribution.shipments.notShipped }];
    case ids.distribution.customerRequisition.id:
      return [
        { id: ids.distribution.customerRequisition.new },
        {
          id: ids.distribution.customerRequisition.emergency,
          hidden: !gates?.emergencyStat,
        },
      ];
    case ids.prescriptions.requests.id:
      // Neither stat carries a gate of its own: both ride the panel's, which
      // is the permission plus the dispensary store.
      return [
        { id: ids.prescriptions.requests.readyToDispense },
        { id: ids.prescriptions.requests.dispensedThisWeek },
      ];
    case ids.inventory.expiringStock.id:
      return [
        { id: ids.inventory.expiringStock.expired },
        { id: ids.inventory.expiringStock.expiringSoon },
        { id: ids.inventory.expiringStock.expiringThreeMonths },
        {
          id: ids.inventory.expiringStock.expiringBetween,
          hidden: !gates?.expiringBetweenThresholdsStat,
        },
      ];
    case ids.inventory.stockLevels.id:
      return [
        {
          id: ids.inventory.stockLevels.outOfStockRecentlyUsed,
          hidden: !gates?.outOfStockRecentlyUsedStat,
        },
        { id: ids.inventory.stockLevels.outOfStock },
        { id: ids.inventory.stockLevels.atRisk, hidden: !gates?.atRiskStat },
        // Ungated, but their labels interpolate threshold slots, so the page
        // holds them back until the store context resolves — `gates` undefined
        // is exactly that state.
        { id: ids.inventory.stockLevels.lowStock, hidden: !gates },
        {
          id: ids.inventory.stockLevels.overstocked,
          hidden: !gates?.overstockedStat,
        },
        { id: ids.inventory.stockLevels.highStock, hidden: !gates },
        { id: ids.inventory.stockLevels.totalItems },
      ];
    default:
      return [];
  }
};
