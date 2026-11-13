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

// From the lowest figure, a quote without one last
const byFigure = figure => (a, b) => {
  const x = a[figure];
  const y = b[figure];
  if (isNumber(x) && isNumber(y) && x !== y) return x - y;
  if (isNumber(x) !== isNumber(y)) return isNumber(x) ? -1 : 1;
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

// Two costs this close, relative to their size, are equal, as the server
// compares them: a cost worked out through a rate and a pack size can differ
// from an equal one in its last binary digit
const costsEqual = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));

// On a line with two or more quotes that aren't disqualified, those of them
// with the cheapest unit cost before any price adjustment
function cheapestAsQuoted(quotes) {
  const candidates = quotes.filter(
    quote => quote.evaluationOutcome !== 'DISQUALIFIED'
  );
  if (candidates.length < 2) return new Set();
  // With a quote that can't be costed in the running, the cheapest can't be
  // told, so none is marked (as the server's lowest is)
  if (!candidates.every(quote => isNumber(quote.unitCost))) return new Set();
  const cheapest = Math.min(...candidates.map(quote => quote.unitCost));
  return new Set(
    candidates.filter(quote => costsEqual(quote.unitCost, cheapest)).map(quote => quote.id)
  );
}

function quoteRow(quote, cheapest) {
  return {
    supplierName: quote.supplierName || '',
    manufacturer: quote.manufacturer || '',
    offeredPackSizeText: formatQuantity(quote.offeredPackSize),
    offeredNumberOfPacksText: formatQuantity(quote.offeredNumberOfPacks),
    offeredQuantityText: formatQuantity(quote.offeredQuantity),
    pricePerPackText: formatPrice(quote.pricePerPack),
    currencyCode: quote.currencyCode || '',
    pricePerPackInStoreCurrencyText: formatPrice(quote.pricePerPackInStoreCurrency),
    unitCostText: formatPrice(quote.unitCost),
    totalInStoreCurrencyText: formatMoney(quote.totalInStoreCurrency),
    leadAndDeliveryText: formatLeadAndDelivery(
      quote.manufacturerLeadTimeWeeks,
      quote.deliveryTimeWeeks
    ),
    shelfLife: quote.shelfLife || '',
    isCheapestAsQuoted: cheapest.has(quote.id),
  };
}

function convert_data(queryResponse) {
  const data = queryResponse.data || {};
  const tender = data.tender || {};
  const lines = asArray((data.tenderEvaluationLines || {}).lines);
  const homeCurrency = asArray((data.currencies || {}).nodes)[0];

  const groups = lines
    .map(line => {
      const quotes = asArray(line.quotes);
      const cheapest = cheapestAsQuoted(quotes);
      return {
        lineNumber: line.lineNumber,
        itemCode: (line.item && line.item.code) || '',
        itemName: line.itemName || (line.item && line.item.name) || '',
        requestedTotalText: formatQuantity(line.totalQuantity),
        // From the cheapest unit cost, before any price adjustment
        quotes: quotes
          .slice()
          .sort(byFigure('unitCost'))
          .map(quote => quoteRow(quote, cheapest)),
      };
    })
    .sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0));

  data.supplierQuotes = {
    number: tender.number,
    description: tender.description || '',
    responseDeadlineDatetime: tender.responseDeadlineDatetime || null,
    storeCurrencyCode: (homeCurrency && homeCurrency.code) || '',
    exchangeRates: exchangeRates(data),
    groups,
  };
  // The raw data is left out so the template can only print the groups
  delete data.tenderEvaluationLines;
  delete data.tenderExchangeRates;
  delete data.currencies;

  return queryResponse;
}

export { convert_data };
