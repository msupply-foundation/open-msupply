// 1234567.5 -> 1,234,567.5
function withSeparators(text) {
  const [whole, fraction] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

// A quantity to at most two decimals, with no trailing zeros; blank when the
// line has none
function formatQuantity(value) {
  if (value === null || value === undefined) return '';
  return withSeparators(String(Math.round(value * 100) / 100));
}

// The query returns a list, but a list can arrive as an object keyed by index
function asArray(nodes) {
  if (Array.isArray(nodes)) return nodes;
  if (nodes && typeof nodes === 'object') {
    return Object.values(nodes).filter(
      value => typeof value === 'object' && value !== null
    );
  }
  return [];
}

// One row of the schedule. Only what suppliers are asked to quote on is
// copied, so a line's internal comment and estimated price can never print,
// even if the query asks for them.
function scheduleRow(line) {
  return {
    lineNumber: line.lineNumber,
    itemCode: line.itemCode || '',
    // The tender line holds the item's current details in Planning and the
    // ones frozen at confirmation from then on
    itemName: line.itemName || '',
    productSpecifications: line.productSpecifications || '',
    packSizeText: formatQuantity(line.packSize),
    numberOfPacksText: formatQuantity(line.numberOfPacks),
    totalQuantityText: formatQuantity(line.totalQuantity),
    unitName: line.unitName || '',
    supplyConditions: line.supplyConditions || '',
  };
}

function convert_data(queryResponse) {
  const data = queryResponse.data || {};
  const tender = data.tender || {};
  const connector = data.tenderLines || {};

  const rows = asArray(connector.nodes)
    .map(scheduleRow)
    .sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0));

  data.schedule = {
    number: tender.number,
    description: tender.description || '',
    incoterm: tender.incoterm || '',
    // Its lines can still change while the tender is in Planning
    isDraft: tender.status === 'PLANNING',
    rows,
  };
  // The raw lines are left out so the template can only print the schedule
  delete data.tenderLines;

  return queryResponse;
}

export { convert_data };
