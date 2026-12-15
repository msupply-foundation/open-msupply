// Requisition journeys, from customer-requisition.har and internal-order.har (browsing) and
// requisition-57 / -1016 / -1955.har (saving) on 3293-measure-journeys.
import { config } from '../lib/config.js';
import { gql, gqlBatch, metrics, nodes } from '../lib/gql.js';
import { tab, think } from '../lib/tab.js';
import { journeyRates } from '../lib/rates.js';
import { pick, roundRandom, weighted } from '../lib/random.js';

let rates;
const linesPer = () => (rates || (rates = journeyRates())).requisition.linesPer;

// Size classes for the failure point: a "50-line" requisition is a small one.
export const sizeClass = lines => (lines <= 100 ? 'small' : lines <= 600 ? 'medium' : lines <= 1500 ? 'large' : 'huge');

// Which requisition to open: a size class by REQ_SIZE_MIX, among the classes this store has.
function chooseRequisition(list) {
  const bySize = {};
  for (const r of list) (bySize[r.size || 'small'] = bySize[r.size || 'small'] || []).push(r);
  const weights = {};
  for (const k in bySize) weights[k] = config.reqSizeMix[k] !== undefined ? config.reqSizeMix[k] : 0.01;
  return pick(bySize[weighted(weights)]);
}

// The values the line editor sends back with a supply quantity (requisition-*.har).
const lineInput = l => ({
  id: l.id,
  supplyQuantity: 10,
  requestedQuantity: l.requestedQuantity || 0,
  stockOnHand: (l.itemStats && l.itemStats.stockOnHand) || 0,
  initialStockOnHand: l.initialStockOnHandUnits || 0,
  averageMonthlyConsumption: l.averageMonthlyConsumption || 0,
  incomingUnits: l.incomingUnits || 0,
  outgoingUnits: l.outgoingUnits || 0,
  lossInUnits: l.lossInUnits || 0,
  additionInUnits: l.additionInUnits || 0,
  expiringUnits: l.expiringUnits || 0,
  daysOutOfStock: l.daysOutOfStock || 0,
  comment: l.comment || '',
  optionId: l.optionId || null,
});

// A response (customer) requisition: list, open, open a line, save lines with OK & Next. Each save
// reloads the whole requisition (#3019) and reads the line stats twice (#3384).
export function requisition() {
  const s = tab.storeId;
  const [, , ctx] = gqlBatch([
    ['globalTableDefaultConfigs', { storeId: s }],
    ['requisitions', { storeId: s, filter: { type: { equalTo: 'RESPONSE' } }, sort: [{ key: 'createdDatetime', desc: true }], page: { first: 50, offset: 0 } }],
    ['requisitionListContext', { storeId: s }],
  ]);
  const customerNameIds = nodes(ctx && ctx.names).map(n => n.id);
  if (customerNameIds.length) gql('customerProgramsGate', { storeId: s, customerNameIds });
  think(3, 8);

  const chosen = chooseRequisition(tab.store.requisitions);
  const opened = gqlBatch([
    ['requisitionDetail', { storeId: s, id: chosen.id }],
    ['requisitionDetailContext', { storeId: s }],
  ]);
  const r = opened[0] && opened[0].requisition;
  const lines = nodes(r && r.lines);
  const size = sizeClass(r && r.lines ? r.lines.totalCount : chosen.lines || 0);
  metrics.reqOpenMs.add(opened.ms, { size });
  metrics.reqOpenSlow.add(opened.ms > config.reqOpenSlowMs, { size });
  if (!r || lines.length === 0) return 'failed';
  if (r.program && r.program.id && r.period && r.period.id) {
    gql('programIndicatorValues', { storeId: s, programId: r.program.id, periodId: r.period.id, customerNameId: r.otherPartyId });
  }
  think(4, 10);

  let i = Math.floor(Math.random() * lines.length);
  let line = lines[i];
  gqlBatch([
    ['responseLineStats', { storeId: s, requisitionLineId: line.id }],
    ['reasonOptions', {}],
  ]);
  const saves = config.readOnly ? 0 : roundRandom(linesPer());
  for (let j = 0; j < saves; j++) {
    think(3, 8);
    gql('updateRequisitionLine', { storeId: s, input: lineInput(line) });
    const calls = [
      ['responseLineStats', { storeId: s, requisitionLineId: line.id }],
      ['requisitionDetail', { storeId: s, id: chosen.id }],
    ];
    if (j < saves - 1) {
      i = (i + 1) % lines.length;
      line = lines[i];
      calls.push(['responseLineStats', { storeId: s, requisitionLineId: line.id }]);
    }
    gqlBatch(calls);
  }
  if (saves === 0) think(3, 8);
  return 'ok';
}

// An internal order, and one line with CIV's plugin panel: the plugin's aggregateAmcInfo query is
// what the workload's "CIV plugin queries" row drives (internal-order.har).
export function internalOrder() {
  const s = tab.storeId;
  gqlBatch([
    ['globalTableDefaultConfigs', { storeId: s }],
    ['internalOrders', { storeId: s, filter: { type: { equalTo: 'REQUEST' } }, sort: [{ key: 'createdDatetime', desc: true }], page: { first: 50, offset: 0 } }],
    ['internalOrderListContext', { storeId: s }],
  ]);
  think(3, 8);
  const id = pick(tab.store.internalOrderIds);
  const [detail, , own] = gqlBatch([
    ['internalOrderDetail', { storeId: s, id }],
    ['internalOrderDetailContext', { storeId: s }],
    ['storeOwnName', { storeId: s }],
  ]);
  const r = detail && detail.requisition;
  const lines = nodes(r && r.lines);
  if (!r || lines.length === 0) return 'failed';
  const ownNameId = own && own.stores && own.stores.nodes && own.stores.nodes[0] && own.stores.nodes[0].name && own.stores.nodes[0].name.id;
  const periodId = r.period && r.period.id;
  if (r.program && r.program.id && periodId && ownNameId) {
    gql('programIndicatorValues', { storeId: s, programId: r.program.id, periodId, customerNameId: ownNameId });
  }
  think(4, 10);
  const line = pick(lines);
  gqlBatch([
    ['requisitionLineConsumptionChart', { storeId: s, lineId: line.id }],
    ['reasonOptions', {}],
    ['campaigns', { storeId: s }],
    [
      'pluginBridgeCall',
      {
        storeId: s,
        pluginCode: 'civ_plugins',
        input: { type: 'aggregateAmcInfo', lines: [{ itemId: line.itemId, outgoing: 0, adjustment: 0 }], periodId, orderType: r.orderType },
      },
    ],
  ]);
  think(3, 8);
  return 'ok';
}
