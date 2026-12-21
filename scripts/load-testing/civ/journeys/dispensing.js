// Dispensing journeys, from dispensing.har (browsing) and prescription.har (saving) on
// 3293-measure-journeys, both recorded on coms-v3 (3.5.0, CIV's Solid plugin) on 15 Dec 2026.
import { config } from '../lib/config.js';
import { gql, gqlBatch, metrics, nodes } from '../lib/gql.js';
import { tab, think, typeInto } from '../lib/tab.js';
import { journeyRates } from '../lib/rates.js';
import { uuidv7 } from '../lib/uuid.js';
import { pick, roundRandom } from '../lib/random.js';

// Packs issued on a prescription line, as recorded.
const PACKS = 3;

let rates;
const linesPer = () => (rates || (rates = journeyRates())).dispense.linesPer;

export const itemsVars = (storeId, prefix) => ({
  storeId,
  filter: Object.assign(
    { type: { equalTo: 'STOCK' }, isVisibleOrOnHand: true, isActiveOrOnHand: true },
    prefix ? { codeOrName: { like: prefix } } : {}
  ),
  sort: [{ key: 'name', desc: false }],
  page: { first: 30, offset: 0 },
});

// Type the start of an item's name into a picker, a search each time typing pauses for the picker's
// wait (#3359; how much is typed and how fast come from CIV's logs, typing.json), and return the item
// the person picks: the one they were typing, or else the first match with stock.
export function typeItem(item) {
  let last = null;
  typeInto(item.name, config.typing.item, config.itemSearchWaitMs, prefix => {
    last = gql('itemsWithStock', itemsVars(tab.storeId, prefix)) || last;
  });
  const found = nodes(last && last.items);
  return found.find(n => n.id === item.id) || found[0] || null;
}

function prescriptionsList() {
  const s = tab.storeId;
  return gqlBatch([
    ['globalTableDefaultConfigs', { storeId: s }],
    ['customFieldDefinitions', { scope: 'prescription' }],
    [
      'prescriptions',
      { storeId: s, filter: {}, sort: [{ key: 'invoiceDatetime', desc: true }], page: { first: 50, offset: 0 }, withMedicines: false },
    ],
  ])[2];
}

// The patient search dialog: a search of the store's patients each time typing pauses for the
// dialog's wait, and from three characters one of other stores' patients too (dispensing.har: 29
// searches for a 16-character code typed 0.45 s a key). How much of the code is typed, how fast, and
// how often it is pasted or scanned whole come from CIV's logs (typing.json).
function typePatientCode(code) {
  const s = tab.storeId;
  const vars = (prefix, isVisible) => ({ storeId: s, filter: { codeOrCode2: { startsWith: prefix }, isVisible }, first: 51, offset: 0 });
  typeInto(code, config.typing.patient, config.patientSearchWaitMs, (prefix, length) => {
    gql('patientFind', vars(prefix, true));
    if (length >= 3) gql('patientFind', vars(prefix, false));
  });
}

function openPrescriptionDetail(id, patientId) {
  const s = tab.storeId;
  const [detail] = gqlBatch([
    ['prescriptionDetail', { storeId: s, id }],
    ['insuranceProviders', { storeId: s }],
  ]);
  const pid = patientId || (detail && detail.invoice && detail.invoice.patient && detail.invoice.patient.id);
  const calls = [
    ['diagnosesActive', {}],
    ['clinicians', { storeId: s }],
    ['programs', { storeId: s }],
  ];
  if (pid) calls.unshift(['insurancePolicies', { storeId: s, nameId: pid }]);
  gqlBatch(calls);
}

function addPrescriptionLine(invoiceId) {
  const s = tab.storeId;
  gqlBatch([
    ['abbreviations', {}],
    ['itemsWithStock', itemsVars(s, null)],
  ]);
  const item = typeItem(pick(tab.store.items));
  if (!item) {
    metrics.stockUnavailable.add(1, { journey: 'dispense' });
    return;
  }
  think(1, 2);
  // Picking it: the stock to issue from, and the picker's first page again (#3339).
  const [edit] = gqlBatch([
    ['prescriptionEditLines', { storeId: s, itemId: item.id, invoiceId }],
    ['itemsWithStock', itemsVars(s, null)],
  ]);
  const draft = (edit && edit.draftStockOutLines && edit.draftStockOutLines.draftLines) || [];
  // By batch, not by object: k6 gives a fresh copy of an element each time an array is read, so
  // `l === use` never matches.
  const use = draft.find(l => (l.availablePacks || 0) >= PACKS && !l.stockLineOnHold);
  if (!use) {
    metrics.stockUnavailable.add(1, { journey: 'dispense' });
    return;
  }
  think(2, 4);
  gql('savePrescriptionItemLines', {
    storeId: s,
    input: {
      invoiceId,
      itemId: item.id,
      lines: draft.map(l => ({ id: l.id || uuidv7(), stockLineId: l.stockLineId, numberOfPacks: l.stockLineId === use.stockLineId ? PACKS : 0 })),
    },
  });
  gql('prescriptionDetail', { storeId: s, id: invoiceId });
}

// Create a prescription: list, new, type the patient's code, pick them, add lines, comment, confirm.
export function dispense() {
  const s = tab.storeId;
  prescriptionsList();
  think(2, 5);
  gql('recentPrescriptionPatients', { storeId: s, first: 40 });
  think(1, 3);
  const patient = pick(tab.store.patients);
  typePatientCode(patient.code);
  think(1, 2);
  const id = uuidv7();
  const ins = gql('insertPrescription', { storeId: s, input: { id, patientId: patient.id } });
  if (!ins || !ins.insertPrescription || !ins.insertPrescription.id) return 'failed';
  openPrescriptionDetail(id, patient.id);
  const lines = Math.max(1, roundRandom(linesPer()));
  for (let i = 0; i < lines; i++) {
    think(2, 5);
    addPrescriptionLine(id);
  }
  think(1, 3);
  gql('updatePrescription', { storeId: s, input: { id, comment: config.tag } });
  think(1, 3);
  gql('updatePrescription', { storeId: s, input: { id, status: config.prescriptionStatus } });
  return 'ok';
}

// Look a patient up and leave: the dispensing dialog, typed, then cancelled (dispensing.har).
export function patientLookup() {
  prescriptionsList();
  think(2, 5);
  gql('recentPrescriptionPatients', { storeId: tab.storeId, first: 40 });
  think(1, 3);
  typePatientCode(pick(tab.store.patients).code);
  think(2, 5);
  return 'ok';
}

// Open an existing prescription from the list (dispensing.har, step "prescription").
export function openPrescription() {
  const list = prescriptionsList();
  const rows = nodes(list && list.invoices);
  if (rows.length === 0) return 'empty';
  think(2, 6);
  openPrescriptionDetail(pick(rows).id, null);
  think(3, 8);
  return 'ok';
}
