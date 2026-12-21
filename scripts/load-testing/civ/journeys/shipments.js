// Outbound shipment journeys, from outbound.har (saving) and customer-requisition.har (browsing,
// steps "outbound-shipments-list" and "outbound-shipment") on 3293-measure-journeys.
import { config } from '../lib/config.js';
import { gql, gqlBatch, metrics, nodes } from '../lib/gql.js';
import { tab, think } from '../lib/tab.js';
import { journeyRates } from '../lib/rates.js';
import { uuidv7 } from '../lib/uuid.js';
import { pick, roundRandom } from '../lib/random.js';
import { itemsVars, typeItem } from './dispensing.js';

// Packs issued on an outbound line, as outbound.har records. (It typed 15 characters of the item's
// name; typeItem types as much as CIV's people do, from the logs.)
const PACKS = 10;

let rates;
const linesPer = () => (rates || (rates = journeyRates())).outbound.linesPer;

const linesVars = (storeId, invoiceId, extra) =>
  Object.assign({ storeId, filter: { invoiceId: { equalTo: invoiceId }, type: { notEqualTo: 'SERVICE' } } }, extra);
const allLines = (s, id) => linesVars(s, id, { sort: [{ key: 'itemName', desc: false }], page: { first: 50, offset: 0 } });

function outboundList(withTableConfig) {
  const s = tab.storeId;
  const calls = [
    ['customFieldDefinitions', { scope: 'outbound_shipment' }],
    ['outboundShipments', { storeId: s, filter: {}, sort: [{ key: 'invoiceNumber', desc: true }], page: { first: 50, offset: 0 } }],
  ];
  if (withTableConfig) calls.unshift(['globalTableDefaultConfigs', { storeId: s }]);
  const out = gqlBatch(calls);
  return out[out.length - 1];
}

function openOutboundDetail(id) {
  const s = tab.storeId;
  const [detail] = gqlBatch([
    ['outboundDetail', { storeId: s, id }],
    ['outboundLines', allLines(s, id)],
    ['locations', { storeId: s }],
  ]);
  const req = detail && detail.invoice && detail.invoice.requisition;
  const calls = [
    ['shippingMethods', { storeId: s }],
    ['campaigns', { storeId: s }],
  ];
  if (req && req.id) calls.unshift(['outboundRequestedActivities', { storeId: s, requisitionId: req.id }]);
  gqlBatch(calls);
}

function addOutboundLine(invoiceId) {
  const s = tab.storeId;
  gql('itemsWithStock', itemsVars(s, null));
  const item = typeItem(pick(tab.store.items));
  if (!item) {
    metrics.stockUnavailable.add(1, { journey: 'outbound' });
    return;
  }
  think(1, 2);
  const [draft] = gqlBatch([
    ['draftStockOutLines', { storeId: s, itemId: item.id, invoiceId }],
    ['itemsWithStock', itemsVars(s, null)],
  ]);
  const lines = (draft && draft.draftStockOutLines && draft.draftStockOutLines.draftLines) || [];
  const use = lines.find(l => (l.availablePacks || 0) >= PACKS && !l.stockLineOnHold);
  if (!use) {
    metrics.stockUnavailable.add(1, { journey: 'outbound' });
    return;
  }
  think(2, 4);
  gql('saveOutboundItemLines', {
    storeId: s,
    input: {
      invoiceId,
      itemId: item.id,
      lines: [
        {
          id: use.id || uuidv7(),
          numberOfPacks: PACKS,
          stockLineId: use.stockLineId,
          receivedNumberOfPacks: null,
          reasonOptionId: null,
          vvmStatusId: null,
          campaignId: null,
          programId: null,
          transferComment: null,
        },
      ],
      placeholderQuantity: 0,
    },
  });
  gqlBatch([
    ['outboundLines', allLines(s, invoiceId)],
    ['outboundDetail', { storeId: s, id: invoiceId }],
  ]);
}

// New outbound shipment: pick a customer, set the reference, add lines, confirm the next status.
export function outbound() {
  const s = tab.storeId;
  outboundList(true);
  think(2, 5);
  const names = gql('searchNames', {
    storeId: s,
    filter: { isCustomer: true, type: { equalAny: ['FACILITY', 'STORE'] }, isVisible: true },
    sort: [{ key: 'name', desc: false }],
    page: { first: 30, offset: 0 },
  });
  const customers = nodes(names && names.names).filter(n => !n.isOnHold && !(n.store && n.store.id === s));
  if (customers.length === 0) return 'no-customer';
  think(2, 4);
  const id = uuidv7();
  const ins = gql('insertOutboundShipment', { storeId: s, input: { id, otherPartyId: pick(customers).id } });
  if (!ins || !ins.insertOutboundShipment || !ins.insertOutboundShipment.id) return 'failed';
  openOutboundDetail(id);
  think(2, 4);
  gql('updateOutboundShipment', { storeId: s, input: { id, theirReference: config.tag } });
  const n = Math.max(1, roundRandom(linesPer()));
  for (let i = 0; i < n; i++) {
    think(2, 4);
    addOutboundLine(id);
  }
  think(2, 4);
  // Confirming: the lines are checked three ways before the status change, then re-read.
  gql('outboundLines', linesVars(s, id, { page: { first: 1 } }));
  gql('outboundLines', { storeId: s, filter: { invoiceId: { equalTo: id }, type: { equalTo: 'STOCK_OUT' } }, page: { first: 1 } });
  gql('outboundLines', {
    storeId: s,
    filter: { invoiceId: { equalTo: id }, type: { notEqualTo: 'SERVICE' }, numberOfPacks: { equalTo: 0 } },
    page: { first: 1000 },
  });
  gql('updateOutboundShipment', { storeId: s, input: { id, status: config.outboundStatus } });
  gqlBatch([
    ['outboundLines', allLines(s, id)],
    ['outboundDetail', { storeId: s, id }],
  ]);
  return 'ok';
}

// Open an existing outbound shipment from the list.
export function openOutbound() {
  const list = outboundList(false);
  const rows = nodes(list && list.invoices);
  if (rows.length === 0) return 'empty';
  think(2, 6);
  openOutboundDetail(pick(rows).id);
  think(3, 8);
  return 'ok';
}
