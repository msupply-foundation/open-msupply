import { describe, expect, it } from 'vitest';
import type { UserPermission } from '@/store/storeContext';
import type { DashboardGates } from './dashboardGates';
import { publishedIds, DASHBOARD_IDS } from './regions';
import {
  panelBuiltIns,
  panelLacksPermission,
  panelOffered,
  panelVisibility,
  permissionHiddenWidgets,
  statBuiltIns,
  widgetBuiltIns,
  widgetShowsPanel,
  type PanelVisibility,
} from './regionBuiltIns';

// The region built-ins restate the page's structure so `mergeRegion` can
// resolve an anchor (sibling ids, in render order, with the gate that hides
// each). These tests are the drift guard: every published id must appear in
// exactly one region, so a built-in added to the page without a home here
// fails. They also pin `panelVisibility`, the single statement of which panels
// render — preference gates AND read permissions together.

const allGatesOn: DashboardGates = {
  emergencyStat: true,
  outOfStockRecentlyUsedStat: true,
  atRiskStat: true,
  overstockedStat: true,
  expiringBetweenThresholdsStat: true,
};

// The permission predicate, as the page passes `hasPermission`: everything
// granted, or everything but the named ones.
const holdingAll =
  (...withheld: UserPermission[]) =>
  (permission: UserPermission) =>
    !withheld.includes(permission);
const holdingNone = () => false;

const allPanelsShown: PanelVisibility = panelVisibility(
  holdingAll(),
  /* dispensary */ true
);

const containers = [
  ...widgetBuiltIns(allPanelsShown).map(w => w.id),
  ...widgetBuiltIns(allPanelsShown).flatMap(w =>
    panelBuiltIns(w.id, allPanelsShown).map(p => p.id)
  ),
];

const everyRegionId = (gates: DashboardGates | undefined): string[] => [
  ...widgetBuiltIns(allPanelsShown).map(w => w.id),
  ...widgetBuiltIns(allPanelsShown).flatMap(w =>
    panelBuiltIns(w.id, allPanelsShown).map(p => p.id)
  ),
  ...containers.flatMap(id => statBuiltIns(id, gates).map(s => s.id)),
];

describe('the region built-ins', () => {
  it('covers every published id exactly once', () => {
    const ids = everyRegionId(allGatesOn);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(publishedIds().sort());
  });

  it('lists the four widgets in card-grid order', () => {
    expect(widgetBuiltIns(allPanelsShown).map(w => w.id)).toEqual([
      'replenishment',
      'distribution',
      'inventory',
      'prescriptions',
    ]);
  });

  it('lists a widget`s panels in render order', () => {
    expect(
      panelBuiltIns(DASHBOARD_IDS.replenishment.id, allPanelsShown).map(
        p => p.id
      )
    ).toEqual([
      'replenishment.inbound',
      'replenishment.inbound-external',
      'replenishment.internal-order',
    ]);
    expect(
      panelBuiltIns(DASHBOARD_IDS.prescriptions.id, allPanelsShown).map(
        p => p.id
      )
    ).toEqual(['prescriptions.requests']);
  });

  it('keeps a gated-off piece present but hidden — its id stays an anchor target', () => {
    const panels = panelBuiltIns(
      DASHBOARD_IDS.prescriptions.id,
      panelVisibility(holdingAll(), /* dispensary */ false)
    );
    expect(panels.map(p => p.id)).toContain('prescriptions.requests');
    expect(panels.find(p => p.id === 'prescriptions.requests')?.hidden).toBe(
      true
    );
  });

  it('keeps a piece the user cannot READ present but hidden, likewise', () => {
    // The anchor target must survive the permission gate too: a contribution
    // anchored to a panel this user can't see still has a place to sort into.
    const panels = panelBuiltIns(
      DASHBOARD_IDS.inventory.id,
      panelVisibility(holdingAll('STOCK_LINE_QUERY'), true)
    );
    expect(panels.map(p => p.id)).toEqual([
      'inventory.expiring-stock',
      'inventory.stock-levels',
    ]);
    expect(panels.every(p => p.hidden)).toBe(true);
  });

  it('hides every gated piece while the store context is unresolved', () => {
    // gates undefined = context not loaded; the page holds each gated piece
    // back.
    const stats = statBuiltIns(
      DASHBOARD_IDS.inventory.stockLevels.id,
      undefined
    );
    expect(stats.filter(s => !s.hidden).map(s => s.id)).toEqual([
      'inventory.stock-levels.out-of-stock',
      'inventory.stock-levels.total-items',
    ]);
  });

  it('has no built-ins for a plugin-contributed container', () => {
    expect(panelBuiltIns('cold_chain.sensors', allPanelsShown)).toEqual([]);
    expect(statBuiltIns('cold_chain.sensors.breaches', allGatesOn)).toEqual([]);
  });
});

describe('panel visibility', () => {
  // Each panel names the permission its counts need (OMS-REG-DB-01.67), and
  // the two that carry a store gate as well need both.
  it('maps each panel to the permission the server checks', () => {
    const panels = (...withheld: UserPermission[]) =>
      panelVisibility(holdingAll(...withheld), true);
    const hidden = (withheld: UserPermission) =>
      Object.entries(panels(withheld))
        .filter(([, shown]) => !shown)
        .map(([id]) => id);

    expect(hidden('INBOUND_SHIPMENT_QUERY')).toEqual(['replenishment.inbound']);
    expect(hidden('INBOUND_SHIPMENT_EXTERNAL_QUERY')).toEqual([
      'replenishment.inbound-external',
    ]);
    expect(hidden('OUTBOUND_SHIPMENT_QUERY')).toEqual([
      'distribution.shipments',
    ]);
    // The wire trap: the resource is RequisitionStats, the permission checked
    // is RequisitionQuery — and it carries both requisition panels.
    expect(hidden('REQUISITION_QUERY')).toEqual([
      'replenishment.internal-order',
      'distribution.customer-requisition',
    ]);
    // One permission, both stock panels.
    expect(hidden('STOCK_LINE_QUERY')).toEqual([
      'inventory.expiring-stock',
      'inventory.stock-levels',
    ]);
    expect(hidden('PRESCRIPTION_REQUEST_QUERY')).toEqual([
      'prescriptions.requests',
    ]);
  });

  it('OMS-REG-DB-01.36: reads the external panel on the external read alone', () => {
    const externalShown = (can: (permission: UserPermission) => boolean) =>
      panelVisibility(can, true)[
        DASHBOARD_IDS.replenishment.inboundExternal.id
      ];
    expect(externalShown(holdingAll())).toBe(true);
    expect(externalShown(holdingAll('INBOUND_SHIPMENT_EXTERNAL_QUERY'))).toBe(
      false
    );
  });

  it('shows the prescriptions panel only with the permission AND a dispensary', () => {
    const shown = (
      can: (permission: UserPermission) => boolean,
      dispensary: boolean
    ) =>
      panelVisibility(can, dispensary)[DASHBOARD_IDS.prescriptions.requests.id];
    expect(shown(holdingAll(), true)).toBe(true);
    expect(shown(holdingAll(), false)).toBe(false);
    expect(shown(holdingAll('PRESCRIPTION_REQUEST_QUERY'), true)).toBe(false);
  });

  it('hides a widget once every one of its panels is hidden', () => {
    // One permission carries both inventory panels, so losing it takes the
    // whole widget (OMS-REG-DB-01.61) — while the distribution widget, whose
    // panels answer to two different permissions, survives losing one.
    const noStock = panelVisibility(holdingAll('STOCK_LINE_QUERY'), true);
    expect(widgetShowsPanel(DASHBOARD_IDS.inventory.id, noStock)).toBe(false);
    expect(
      widgetBuiltIns(noStock).find(w => w.id === DASHBOARD_IDS.inventory.id)
        ?.hidden
    ).toBe(true);

    const noOutbound = panelVisibility(
      holdingAll('OUTBOUND_SHIPMENT_QUERY'),
      true
    );
    expect(widgetShowsPanel(DASHBOARD_IDS.distribution.id, noOutbound)).toBe(
      true
    );
  });

  it('hides every widget when the user holds no count permission at all', () => {
    const none = panelVisibility(holdingNone, true);
    expect(Object.values(none).some(Boolean)).toBe(false);
    expect(widgetBuiltIns(none).every(w => w.hidden)).toBe(true);
  });
});

describe('panels the user cannot read', () => {
  const offeredEverywhere = panelOffered(holdingAll(), /* dispensary */ true);

  it('OMS-REG-DB-01.67: a panel the user cannot read says No permission inside a widget that renders', () => {
    // Distribution keeps its requisition panel, so its shipments panel stays
    // on screen as "No permission" rather than vanishing.
    const noOutbound = panelVisibility(
      holdingAll('OUTBOUND_SHIPMENT_QUERY'),
      true
    );
    expect(
      panelLacksPermission(
        DASHBOARD_IDS.distribution.shipments.id,
        noOutbound,
        offeredEverywhere
      )
    ).toBe(true);
    expect(
      panelLacksPermission(
        DASHBOARD_IDS.distribution.customerRequisition.id,
        noOutbound,
        offeredEverywhere
      )
    ).toBe(false);
    // On screen, so a contribution anchored to it still lands beside it.
    expect(
      panelBuiltIns(
        DASHBOARD_IDS.distribution.id,
        noOutbound,
        offeredEverywhere
      )
    ).toEqual([
      { id: DASHBOARD_IDS.distribution.shipments.id, hidden: false },
      { id: DASHBOARD_IDS.distribution.customerRequisition.id, hidden: false },
    ]);
    // Without the store's offer the flags are readability alone — what
    // decides whether the widget renders.
    expect(
      panelBuiltIns(DASHBOARD_IDS.distribution.id, noOutbound).map(
        p => p.hidden
      )
    ).toEqual([true, false]);
  });

  it('OMS-REG-DB-01.67: a panel the store does not offer is never shown as No permission', () => {
    const offeredHere = panelOffered(holdingAll(), /* dispensary */ false);
    const panels = panelVisibility(holdingAll(), false);
    expect(
      panelLacksPermission(
        DASHBOARD_IDS.prescriptions.requests.id,
        panels,
        offeredHere
      )
    ).toBe(false);
    expect(
      panelBuiltIns(DASHBOARD_IDS.prescriptions.id, panels, offeredHere)
    ).toEqual([{ id: DASHBOARD_IDS.prescriptions.requests.id, hidden: true }]);
  });

  it('OMS-REG-DB-01.36: without the external read, the external panel is absent, never No permission', () => {
    const can = holdingAll('INBOUND_SHIPMENT_EXTERNAL_QUERY');
    const panels = panelVisibility(can, true);
    const offered = panelOffered(can, true);
    expect(
      panelLacksPermission(
        DASHBOARD_IDS.replenishment.inboundExternal.id,
        panels,
        offered
      )
    ).toBe(false);
    expect(
      panelBuiltIns(DASHBOARD_IDS.replenishment.id, panels, offered).find(
        p => p.id === DASHBOARD_IDS.replenishment.inboundExternal.id
      )?.hidden
    ).toBe(true);
    // Holding neither inbound read, the plain inbound panel still says No
    // permission while the external one stays out of it.
    const neither = holdingAll(
      'INBOUND_SHIPMENT_QUERY',
      'INBOUND_SHIPMENT_EXTERNAL_QUERY'
    );
    expect(
      panelLacksPermission(
        DASHBOARD_IDS.replenishment.inbound.id,
        panelVisibility(neither, true),
        panelOffered(neither, true)
      )
    ).toBe(true);
  });

  it('OMS-REG-DB-01.68: names each widget with no panel the user can read, in render order', () => {
    const noStockNoOutbound = panelVisibility(
      holdingAll('STOCK_LINE_QUERY', 'OUTBOUND_SHIPMENT_QUERY'),
      true
    );
    // Distribution keeps its requisition panel, so only Inventory goes.
    expect(
      permissionHiddenWidgets(noStockNoOutbound, offeredEverywhere)
    ).toEqual([DASHBOARD_IDS.inventory.id]);

    expect(
      permissionHiddenWidgets(
        panelVisibility(holdingAll(), true),
        offeredEverywhere
      )
    ).toEqual([]);
  });

  it('OMS-REG-DB-01.68: does not name a widget the store does not offer', () => {
    // Outside a dispensary store the Prescriptions widget is not part of the
    // dashboard, so no permission would bring it back.
    expect(
      permissionHiddenWidgets(
        panelVisibility(holdingAll('PRESCRIPTION_REQUEST_QUERY'), false),
        panelOffered(holdingAll('PRESCRIPTION_REQUEST_QUERY'), false)
      )
    ).toEqual([]);
    expect(
      permissionHiddenWidgets(
        panelVisibility(holdingAll('PRESCRIPTION_REQUEST_QUERY'), true),
        offeredEverywhere
      )
    ).toEqual([DASHBOARD_IDS.prescriptions.id]);
  });

  it('OMS-REG-DB-01.69: names every widget when the user holds no count permission', () => {
    expect(
      permissionHiddenWidgets(
        panelVisibility(holdingNone, true),
        offeredEverywhere
      )
    ).toEqual([
      DASHBOARD_IDS.replenishment.id,
      DASHBOARD_IDS.distribution.id,
      DASHBOARD_IDS.inventory.id,
      DASHBOARD_IDS.prescriptions.id,
    ]);
  });
});
