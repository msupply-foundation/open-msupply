// 1234567.5 -> 1,234,567.5
function withSeparators(text) {
  const [whole, fraction] = text.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

// A quantity to at most two decimals, with no trailing zeros; blank when
// there is none
function formatQuantity(value) {
  if (!isNumber(value)) return '';
  return withSeparators(String(Math.round(value * 100) / 100));
}

// A price to at least two decimals and up to four, so a small price is not
// rounded away
function formatPrice(value) {
  if (!isNumber(value)) return '';
  return withSeparators(value.toFixed(4).replace(/0{1,2}$/, ''));
}

// A total to two decimals
function formatMoney(value) {
  if (!isNumber(value)) return '';
  return withSeparators(value.toFixed(2));
}

// A rate to up to six decimals, with no trailing zeros
function formatRate(value) {
  if (!isNumber(value)) return '';
  return withSeparators(value.toFixed(6).replace(/\.?0+$/, ''));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A date as the API gives it, 2027-01-10 -> 10 Jan 2027; blank when there is none
function formatDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  if (!match) return '';
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

// The manufacturer lead time and delivery time, in weeks, as "6 + 3"; a time
// not given reads "-"
function formatLeadAndDelivery(lead, delivery) {
  if (!isNumber(lead) && !isNumber(delivery)) return '';
  const weeks = value => (isNumber(value) ? String(value) : '-');
  return `${weeks(lead)} + ${weeks(delivery)}`;
}

// A pack size and number of packs as "100 × 20"; blank without both
function formatPacks(packSize, numberOfPacks) {
  if (!isNumber(packSize) || !isNumber(numberOfPacks)) return '';
  return `${formatQuantity(packSize)} × ${formatQuantity(numberOfPacks)}`;
}

// What the line asks for, as "100 × 20 = 2,000 capsule", or "2,000 capsule"
// when it asks for units rather than packs
function formatRequested(line) {
  const total = [formatQuantity(line.totalQuantity), line.unitName || '']
    .filter(Boolean)
    .join(' ');
  const packs = formatPacks(line.packSize, line.numberOfPacks);
  return packs ? `${packs} = ${total}` : total;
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

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const lower = text => (text || '').toLowerCase();

// The supplier-name order: by supplier, then a supplier's own quotes by
// manufacturer, then brand name, then a fixed order
const bySupplier = (a, b) =>
  compareText(lower(a.supplierName), lower(b.supplierName)) ||
  compareText(lower(a.manufacturer), lower(b.manufacturer)) ||
  compareText(lower(a.brandName), lower(b.brandName)) ||
  compareText(a.id || '', b.id || '');

const OUTCOME_ORDER = { ACCEPTABLE: 0, NOT_EVALUATED: 1, DISQUALIFIED: 2 };
const outcomeOrder = quote =>
  quote.evaluationOutcome in OUTCOME_ORDER
    ? OUTCOME_ORDER[quote.evaluationOutcome]
    : OUTCOME_ORDER.NOT_EVALUATED;

// By outcome: the acceptable quotes, then those not evaluated, then the
// disqualified ones, each by supplier name
const byOutcome = (a, b) => outcomeOrder(a) - outcomeOrder(b) || bySupplier(a, b);

// With prices: the acceptable quotes by rank, then those not evaluated, then
// the disqualified ones, each by supplier name. An acceptable quote has a rank;
// one without follows the ranked ones
const byRank = (a, b) => {
  const outcome = outcomeOrder(a) - outcomeOrder(b);
  if (outcome !== 0) return outcome;
  if (isNumber(a.rank) && isNumber(b.rank) && a.rank !== b.rank) return a.rank - b.rank;
  if (isNumber(a.rank) !== isNumber(b.rank)) return isNumber(a.rank) ? -1 : 1;
  return bySupplier(a, b);
};

// The rates the report's amounts in the store's currency were worked out with:
// those of the currencies the tender's quotes are in, each as "code rate (date)"
function exchangeRates(data) {
  const node = data.tenderExchangeRates || {};
  return {
    confirmedDatetime: node.exchangeRatesConfirmedDatetime || null,
    rates: asArray(node.nodes)
      .filter(rate => rate.quoteCount > 0)
      .map(rate => {
        const code = (rate.currency && rate.currency.code) || '';
        const day = formatDay(rate.rateDate);
        return {
          currencyCode: code,
          text: `${code} ${formatRate(rate.rate)}${day ? ` (${day})` : ''}`,
        };
      }),
  };
}

// The price per pack in the quote's currency, with the amount in the store's
// in brackets: "4.50 USD (7.50 NZD)". A quote in the store's currency, or one
// the tender has no rate for, has just its own
function formatPricePerPack(quote, storeCurrencyCode) {
  const own = [formatPrice(quote.pricePerPack), quote.currencyCode || '']
    .filter(Boolean)
    .join(' ');
  if (!own) return '';
  const inStore = formatPrice(quote.pricePerPackInStoreCurrency);
  if (!inStore || quote.currencyCode === storeCurrencyCode) return own;
  return `${own} (${[inStore, storeCurrencyCode].filter(Boolean).join(' ')})`;
}

function quoteRow(quote, includePrices, storeCurrencyCode) {
  const row = {
    supplierName: quote.supplierName || '',
    manufacturer: quote.manufacturer || '',
    packsText: formatPacks(quote.offeredPackSize, quote.offeredNumberOfPacks),
    offeredQuantityText: formatQuantity(quote.offeredQuantity),
    shelfLife: quote.shelfLife || '',
    leadAndDeliveryText: formatLeadAndDelivery(
      quote.manufacturerLeadTimeWeeks,
      quote.deliveryTimeWeeks
    ),
    evaluationOutcome: quote.evaluationOutcome || 'NOT_EVALUATED',
    isPreferred: quote.isPreferred === true,
    evaluatorComment: quote.evaluatorComment || '',
  };
  // A price-blind copy holds no price, total or rank at all, so none can print
  if (includePrices) {
    row.pricePerPackText = formatPricePerPack(quote, storeCurrencyCode);
    row.totalInStoreCurrencyText = formatMoney(quote.totalInStoreCurrency);
    row.rank = isNumber(quote.rank) ? quote.rank : '';
  }
  return row;
}

// An invited supplier responded once it has a date responded, or quotes
const hasResponded = supplier =>
  Boolean(supplier.dateResponded) ||
  (isNumber((supplier.counts || {}).quotes) && supplier.counts.quotes > 0);

function convert_data(queryResponse) {
  const data = queryResponse.data || {};
  const args = queryResponse.arguments || {};
  const tender = data.tender || {};
  const lines = asArray((data.tenderEvaluationLines || {}).lines);
  const invited = asArray((data.tenderSuppliers || {}).nodes);
  const homeCurrency = asArray((data.currencies || {}).nodes)[0];

  // On by default: only a choice to leave them out does
  const includePrices = args.includePrices !== false;
  const storeCurrencyCode = (homeCurrency && homeCurrency.code) || '';

  const groups = lines
    .map(line => ({
      lineNumber: line.lineNumber,
      itemCode: (line.item && line.item.code) || '',
      itemName: line.itemName || (line.item && line.item.name) || '',
      packSizeText: formatQuantity(line.packSize),
      numberOfPacksText: formatQuantity(line.numberOfPacks),
      requestedTotalText: formatQuantity(line.totalQuantity),
      requestedText: formatRequested(line),
      supplyConditions: line.supplyConditions || '',
      evaluationNote: line.evaluationNote || '',
      quotes: asArray(line.quotes)
        .slice()
        .sort(includePrices ? byRank : byOutcome)
        .map(quote => quoteRow(quote, includePrices, storeCurrencyCode)),
    }))
    .sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0));

  data.evaluation = {
    number: tender.number,
    description: tender.description || '',
    responseDeadlineDatetime: tender.responseDeadlineDatetime || null,
    invitedCount: invited.length,
    respondedCount: invited.filter(hasResponded).length,
    includePrices,
    storeCurrencyCode: includePrices ? storeCurrencyCode : '',
    // Price blind, no rates either
    exchangeRates: includePrices ? exchangeRates(data) : null,
    groups,
  };
  // The raw data is left out so the template can only print the groups, and a
  // price-blind copy can't print a price from it
  delete data.tenderEvaluationLines;
  delete data.tenderExchangeRates;
  delete data.tenderSuppliers;
  delete data.currencies;

  return queryResponse;
}

export { convert_data };
