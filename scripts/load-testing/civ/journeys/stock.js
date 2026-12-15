// Item and stocktake journeys, from stock.har (browsing) and stocktake-count.har (saving) on
// 3293-measure-journeys.
import { config } from '../lib/config.js';
import { gql, gqlBatch, nodes } from '../lib/gql.js';
import { tab, think } from '../lib/tab.js';
import { journeyRates } from '../lib/rates.js';
import { pick } from '../lib/random.js';

let rates;
const linesPer = () => (rates || (rates = journeyRates())).stocktakeCount.linesPer;

// The item list, then one item (stock.har, steps "items-list" and "item").
export function itemList() {
  const s = tab.storeId;
  const [, items] = gqlBatch([
    ['customFieldDefinitions', { scope: 'item' }],
    [
      'items',
      {
        storeId: s,
        filter: { isActive: true, type: { equalTo: 'STOCK' }, isVisibleOrOnHand: true },
        sort: [{ key: 'name', desc: false }],
        page: { first: 50, offset: 0 },
      },
    ],
    ['itemPreferences', { storeId: s }],
    ['itemMasterLists', { storeId: s }],
  ]);
  const rows = nodes(items && items.items);
  if (rows.length === 0) return 'empty';
  think(3, 8);
  gqlBatch([
    ['itemDetail', { storeId: s, id: { equalTo: pick(rows).id } }],
    ['itemPreferences', { storeId: s }],
  ]);
  think(3, 8);
  return 'ok';
}

const allLinesVars = (s, stocktakeId) => ({
  storeId: s,
  stocktakeId,
  filter: {},
  sort: [{ key: 'itemName', desc: false }],
  page: { first: 50, offset: 0 },
});

function openStocktake(id) {
  const s = tab.storeId;
  gqlBatch([
    ['stocktakeDetail', { storeId: s, stocktakeId: id }],
    ['locationsWithVolume', { storeId: s }],
  ]);
  const [, lines] = gqlBatch([
    ['campaigns', { storeId: s }],
    ['stocktakeLines', allLinesVars(s, id)],
  ]);
  return nodes(lines && lines.stocktakeLines);
}

// The stocktakes list, then one stocktake's first page of lines.
export function stocktakeOpen() {
  const s = tab.storeId;
  const [, list] = gqlBatch([
    ['globalTableDefaultConfigs', { storeId: s }],
    ['stocktakes', { storeId: s, filter: {}, sort: [{ key: 'createdDatetime', desc: true }], page: { first: 50, offset: 0 } }],
    ['stocktakeCount', { storeId: s }],
  ]);
  const rows = nodes(list && list.stocktakes);
  if (rows.length === 0) return 'empty';
  think(2, 6);
  openStocktake(pick(rows).id);
  think(3, 8);
  return 'ok';
}

const itemLinesVars = (s, stocktakeId, itemId) => ({ storeId: s, stocktakeId, filter: { itemId: { equalTo: itemId } }, page: { first: 500 } });

// The line editor for one item: its stocktake lines, variants, other stock lines, programs.
function openLineEditor(stocktakeId, line, first) {
  const s = tab.storeId;
  const itemId = line.item.id;
  const calls = [['stocktakeLines', itemLinesVars(s, stocktakeId, itemId)]];
  if (first) calls.unshift(['reasonOptions', {}]);
  const out = gqlBatch(calls);
  const own = nodes(out[out.length - 1] && out[out.length - 1].stocktakeLines);
  const exclude = own.map(l => l.stockLine && l.stockLine.id).filter(Boolean);
  gql('itemVariants', { storeId: s, itemId });
  gql('stockLinesByItem', { storeId: s, itemId, excludeStockLineIds: exclude });
}

// Counted at the snapshot, so finalising later changes no stock (stocktake-count.har).
const updateInput = l => ({
  id: l.id,
  batch: l.batch,
  expiryDate: { value: l.expiryDate },
  manufactureDate: { value: l.manufactureDate },
  location: { value: l.location ? l.location.id : null },
  countedNumberOfPacks: l.snapshotNumberOfPacks,
  packSize: l.packSize,
  sellPricePerPack: l.sellPricePerPack,
  costPricePerPack: l.costPricePerPack,
  comment: l.comment,
  note: l.note,
  volumePerPack: l.volumePerPack,
  reasonOptionId: null,
  vvmStatusId: { value: l.vvmStatus ? l.vvmStatus.id : null },
  donorId: { value: l.donorId || null },
  manufacturerId: { value: l.manufacturer ? l.manufacturer.id : null },
  campaignId: { value: l.campaign ? l.campaign.id : null },
  programId: { value: l.program ? l.program.id : null },
});

// Count lines of a stocktake left open for the test (data file: stocktakeIds), OK & Next between
// them: each save re-reads the first page of lines, the next line's editor, and the program lists
// (#3391).
export function stocktakeCount() {
  const s = tab.storeId;
  const id = pick(tab.store.stocktakeIds);
  gql('globalTableDefaultConfigs', { storeId: s });
  const lines = openStocktake(id).filter(l => l.item && l.item.id);
  if (lines.length === 0) return 'empty';
  think(2, 5);
  const n = Math.min(lines.length, Math.max(1, Math.round(linesPer())));
  const start = Math.floor(Math.random() * lines.length);
  let line = lines[start];
  openLineEditor(id, line, true);
  gql('itemPrograms', { storeId: s, itemId: line.item.id });
  for (let j = 0; j < n; j++) {
    think(3, 6);
    if (!config.readOnly) gql('batchStocktakeLines', { storeId: s, insert: [], update: [updateInput(line)], delete: [] });
    if (j === n - 1) {
      gql('stocktakeLines', allLinesVars(s, id));
      break;
    }
    const next = lines[(start + j + 1) % lines.length];
    gqlBatch([
      ['stocktakeLines', allLinesVars(s, id)],
      ['itemPrograms', { storeId: s, itemId: line.item.id }],
    ]);
    openLineEditor(id, next, false);
    gqlBatch([
      ['itemPrograms', { storeId: s, itemId: line.item.id }],
      ['itemPrograms', { storeId: s, itemId: next.item.id }],
    ]);
    line = next;
  }
  return config.readOnly ? 'read-only' : 'ok';
}
