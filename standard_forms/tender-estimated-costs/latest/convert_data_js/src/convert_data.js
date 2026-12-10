const BASES = ['LAST_PURCHASE', 'AVERAGE_PRICE', 'ESTIMATED_PRICE'];
const DEFAULT_MONTHS = 12;

// 1234567.5 -> 1,234,567.5
function withSeparators(text) {
  const [whole, fraction] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

// Money to two decimals
function formatMoney(value) {
  return withSeparators(value.toFixed(2));
}

// A price per pack to at least two decimals and up to four, so a small price
// is not rounded away
function formatPrice(value) {
  return withSeparators(value.toFixed(4).replace(/0{1,2}$/, ''));
}

// A quantity to at most two decimals, with no trailing zeros
function formatQuantity(value) {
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

function costRow(line) {
  const hasPrice = isNumber(line.pricePerUnit);
  const hasPackSize = isNumber(line.packSize);
  const purchase = line.lastPurchase || null;
  const item = line.item || {};

  return {
    lineNumber: line.lineNumber,
    itemCode: item.code || '',
    itemName: item.name || '',
    // A line asking for a total quantity with no pack size shows the total in
    // place of the number of packs
    quantityText: hasPackSize
      ? isNumber(line.numberOfPacks)
        ? formatQuantity(line.numberOfPacks)
        : ''
      : isNumber(line.totalQuantity)
        ? formatQuantity(line.totalQuantity)
        : '',
    isTotalQuantity: !hasPackSize,
    packSizeText: hasPackSize ? formatQuantity(line.packSize) : '',
    hasPrice,
    predictedPricePerPackText: isNumber(line.predictedPricePerPack)
      ? formatPrice(line.predictedPricePerPack)
      : '',
    predictedCostText: isNumber(line.predictedCost)
      ? formatMoney(line.predictedCost)
      : '',
    purchase: purchase
      ? {
          receivedDatetime: purchase.receivedDatetime,
          packSizeText: formatQuantity(purchase.packSize),
          costPricePerPackText: formatPrice(purchase.costPricePerPack),
        }
      : null,
  };
}

function convert_data(queryResponse) {
  const data = queryResponse.data || {};
  const args = queryResponse.arguments || {};
  const tender = data.tender || {};
  const costs = data.tenderEstimatedCosts || {};
  const currencies = data.currencies && asArray(data.currencies.nodes);

  const basis = BASES.includes(args.basis) ? args.basis : 'LAST_PURCHASE';
  const rows = asArray(costs.lines)
    .map(costRow)
    .sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0));

  data.estimatedCosts = {
    number: tender.number,
    description: tender.description || '',
    basis,
    isLastPurchase: basis === 'LAST_PURCHASE',
    months: isNumber(costs.months) ? costs.months : DEFAULT_MONTHS,
    currencyCode: currencies && currencies[0] ? currencies[0].code : '',
    rows,
    linesWithoutPrice: isNumber(costs.linesWithoutPrice)
      ? costs.linesWithoutPrice
      : rows.filter(row => !row.hasPrice).length,
    totalCostText: formatMoney(isNumber(costs.totalCost) ? costs.totalCost : 0),
  };

  return queryResponse;
}

export { convert_data };
