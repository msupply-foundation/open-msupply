// Turns workload.json (3.4.0 requests per hour in CIV's busiest hour) into k6 journeys per hour at
// 1x, and spreads each journey's rate over the open tabs whose store can do it.
//
// The rule for each journey is beside it. In short: a journey is driven by the row of the request
// only it sends (create a prescription -> insertPrescription), its sub-steps come from ratios of rows
// (lines per prescription = line saves / prescriptions), and a row's requests that a driven journey
// already sends are taken off before the row drives a journey of its own (the item searches typed
// while adding prescription lines aren't sent again by the item-list journey).
import { config } from './config.js';

const byId = {};
for (const a of config.workload.actions) byId[a.id] = a;
const conv = config.workload.conversions;

// Requests per hour of one table row in the chosen busiest hour.
export const row = id => byId[id][config.profile];

const pos = x => Math.max(0, x);

export function journeyRates() {
  const r = row;
  const reRead = conv.reReadAfterSave.value ? 1 : 0;
  const perCode = conv.patientSearchesPerTypedCode.value;
  const perItem = conv.itemSearchesPerItemPicked.value;

  const dispense = r('createPrescription');
  const prescriptionLines = r('savePrescriptionLine');
  // draftStockOutLines serves prescriptions and outbound shipments alike; what prescriptions don't
  // use is taken as outbound shipment lines.
  const outboundLines = pos(r('pickStock') - prescriptionLines);
  const outbound = pos((r('editShipment') - outboundLines) / conv.editsPerOutboundShipment.value);
  const patientLookup = pos((r('patientSearch') - dispense * perCode) / perCode);
  // Visits, not requests: the tab re-reads a record many times while someone works in it. Each
  // created prescription or shipment is one visit, so the open-only journeys are the rest.
  const openInvoices = pos(r('shipmentOrPrescriptionVisits') - dispense - outbound);
  const prescriptionShare = r('pickStock') > 0 ? prescriptionLines / r('pickStock') : 0.5;
  const itemList = pos(r('itemSearch') / perItem - prescriptionLines - outboundLines);
  const stocktakeLinesPer = conv.stocktakeLinesCountedPerSession.value;
  const stocktakeCount = r('saveStocktakeLines') / stocktakeLinesPer;
  // Every counting session opens its stocktake too, so the open-only journey is the rest.
  const stocktakeOpen = pos(r('openStocktake') - stocktakeCount);
  const requisition = pos(r('openRequisition') - reRead * r('saveRequisitionLine'));

  return {
    dispense: { perHour: dispense, linesPer: dispense ? prescriptionLines / dispense : 0, rule: 'Create a prescription; lines = Save a prescription line / Create a prescription' },
    patientLookup: { perHour: patientLookup, rule: '(Patient search - Create a prescription x searches per code) / searches per code' },
    openPrescription: { perHour: openInvoices * prescriptionShare, rule: 'Visits to a shipment or prescription, less the ones the saving journeys make, x prescription share of Pick stock' },
    openOutbound: { perHour: openInvoices * (1 - prescriptionShare), rule: 'the rest of that' },
    outbound: { perHour: outbound, linesPer: outbound ? outboundLines / outbound : 0, rule: '(Edit a shipment - outbound lines) / edits per shipment; outbound lines = Pick stock - Save a prescription line' },
    itemList: { perHour: itemList, rule: 'Item search / searches per item picked, less items picked in the line journeys' },
    stocktakeOpen: { perHour: stocktakeOpen, rule: 'Open a stocktake - counting sessions' },
    stocktakeCount: { perHour: stocktakeCount, linesPer: stocktakeLinesPer, rule: 'Save stocktake lines / lines per session' },
    requisition: { perHour: requisition, linesPer: requisition ? r('saveRequisitionLine') / requisition : 0, rule: 'Open a requisition - Save a requisition line (re-reads); lines = saves / opens' },
    internalOrder: { perHour: r('civPluginQueries'), rule: 'CIV plugin queries (one per internal order line opened)' },
  };
}

// Rows no journey sends yet: reported at the start of every run.
export const notSent = () => [{ id: 'runReport', perHour: row('runReport'), why: 'no recording of a report yet' }];

// --- tabs and stores

// Store id -> its place in config.stores (a SharedArray: each read parses the element again).
const storeIndex = {};
for (let i = 0; i < config.stores.length; i++) storeIndex[config.stores[i].storeId] = i;
const storeCache = {};
const storeById = id => {
  if (!(id in storeCache)) storeCache[id] = id in storeIndex ? config.stores[storeIndex[id]] : { storeId: id };
  return storeCache[id];
};

const has = (s, key) => Array.isArray(s[key]) && s[key].length > 0;
export const NEEDS = {
  dispense: s => !!s.dispensary && has(s, 'patients') && has(s, 'items'),
  patientLookup: s => !!s.dispensary && has(s, 'patients'),
  openPrescription: s => !!s.dispensary,
  outbound: s => !!s.supplies && has(s, 'items'),
  openOutbound: s => !!s.supplies,
  itemList: _s => true,
  stocktakeOpen: _s => true,
  stocktakeCount: s => has(s, 'stocktakeIds'),
  requisition: s => has(s, 'requisitions'),
  internalOrder: s => has(s, 'internalOrderIds'),
};

// Tab i (0-based, in the order tabs open) uses account i mod A, and that account's stores in turn.
export function tabAccount(i) {
  const accounts = config.accounts;
  const account = accounts[i % accounts.length];
  const storeId = account.storeIds[Math.floor(i / accounts.length) % account.storeIds.length];
  return { account, storeId, store: storeById(storeId) };
}

const enabled = name => config.journeys.length === 0 || config.journeys.includes(name);

// Journeys per hour for one tab, at multiplier m with `tabs` tabs open: each journey's m x rate,
// shared evenly among the open tabs whose store can do it.
const cache = {};
export function tabRates(tabIndex, m, tabs) {
  const key = `${m}|${tabs}`;
  if (!cache[key]) {
    const rates = journeyRates();
    const eligible = {};
    for (const j in NEEDS) eligible[j] = 0;
    for (let i = 0; i < tabs; i++) {
      const { store } = tabAccount(i);
      for (const j in NEEDS) if (NEEDS[j](store)) eligible[j]++;
    }
    cache[key] = { rates, eligible };
  }
  const { rates, eligible } = cache[key];
  const { store } = tabAccount(tabIndex);
  const out = {};
  for (const j in NEEDS) {
    if (!enabled(j) || !NEEDS[j](store) || eligible[j] === 0) continue;
    if (config.readOnly && (j === 'dispense' || j === 'outbound' || j === 'stocktakeCount')) continue;
    out[j] = (rates[j].perHour * m) / eligible[j];
  }
  return out;
}

// For the run's opening report: each journey's rate and how many of the first step's tabs can do it.
export function rateReport(tabs) {
  const rates = journeyRates();
  const lines = [];
  for (const j in rates) {
    let n = 0;
    for (let i = 0; i < tabs; i++) if (NEEDS[j](tabAccount(i).store)) n++;
    const lp = rates[j].linesPer !== undefined ? `, ${rates[j].linesPer.toFixed(2)} lines each` : '';
    const flag = n === 0 && rates[j].perHour > 0 ? '   NOT SENT: no tab has a store with the data it needs' : '';
    lines.push(`  ${j.padEnd(17)} ${rates[j].perHour.toFixed(1).padStart(7)}/h at 1x${lp}; ${n}/${tabs} tabs can${flag}`);
  }
  for (const x of notSent()) lines.push(`  ${x.id.padEnd(17)} ${x.perHour.toFixed(1).padStart(7)}/h at 1x   NOT SENT: ${x.why}`);
  return lines.join('\n');
}
