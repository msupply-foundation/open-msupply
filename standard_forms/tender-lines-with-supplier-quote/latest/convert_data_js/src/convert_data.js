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

// A price per pack to at least two decimals and up to four, so a small price
// is not rounded away
function formatPrice(value) {
  if (!isNumber(value)) return '';
  return withSeparators(value.toFixed(4).replace(/0{1,2}$/, ''));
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

// One row of a tender line's group: the supplier and every detail of its quote
function quoteRow(quote) {
  return {
    supplierName: quote.supplierName || '',
    supplierCode: quote.supplierCode || '',
    supplierReference: quote.supplierReference || '',
    offeredNumberOfPacksText: formatQuantity(quote.offeredNumberOfPacks),
    offeredPackSizeText: formatQuantity(quote.offeredPackSize),
    // In the quote's own currency, as quoted
    pricePerPackText: formatPrice(quote.pricePerPack),
    currencyCode: quote.currencyCode || '',
    manufacturer: quote.manufacturer || '',
    brandName: quote.brandName || '',
    countryOfOrigin: quote.countryOfOrigin || '',
    shelfLife: quote.shelfLife || '',
    manufacturerLeadTimeWeeks: isNumber(quote.manufacturerLeadTimeWeeks)
      ? quote.manufacturerLeadTimeWeeks
      : '',
    deliveryTimeWeeks: isNumber(quote.deliveryTimeWeeks)
      ? quote.deliveryTimeWeeks
      : '',
    deliveryMethod: quote.deliveryMethod || '',
    leadTimeComment: quote.leadTimeComment || '',
    supplierComment: quote.supplierComment || '',
  };
}

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// tenderQuotes returns them in this order too; sorting here keeps it whatever
// order they arrive in
const bySupplier = (a, b) =>
  compareText(a.supplierName.toLowerCase(), b.supplierName.toLowerCase()) ||
  compareText(a.supplierCode, b.supplierCode);

function convert_data(queryResponse) {
  const data = queryResponse.data || {};
  const args = queryResponse.arguments || {};
  const tender = data.tender || {};
  const lines = asArray((data.tenderLines || {}).nodes);
  const quotes = asArray((data.tenderQuotes || {}).nodes);

  // The supplier option: one supplier's quotes, or every supplier's when none
  // is chosen
  const supplierId =
    typeof args.supplierId === 'string' && args.supplierId !== ''
      ? args.supplierId
      : null;
  const shown = supplierId
    ? quotes.filter(quote => quote.supplierNameId === supplierId)
    : quotes;

  const groups = lines
    .map(line => ({
      lineNumber: line.lineNumber,
      itemCode: line.itemCode || '',
      itemName: line.itemName || '',
      requestedTotalText: formatQuantity(line.totalQuantity),
      // A line no one quoted for is listed with no rows under it
      quotes: shown
        .filter(quote => quote.tenderLineId === line.id)
        .map(quoteRow)
        .sort(bySupplier),
    }))
    .sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0));

  // The chosen supplier's name comes from the name itself, so it is shown for a
  // supplier with no quotes on the tender; a supplier's quote names it too
  const chosenName = asArray((data.names || {}).nodes).find(
    name => name.id === supplierId
  );
  const chosenQuote = supplierId
    ? quotes.find(quote => quote.supplierNameId === supplierId)
    : null;

  data.linesWithQuotes = {
    number: tender.number,
    description: tender.description || '',
    isOneSupplier: supplierId !== null,
    supplierName: supplierId
      ? (chosenName && chosenName.name) ||
        (chosenQuote && chosenQuote.supplierName) ||
        ''
      : '',
    groups,
  };
  // The raw quotes are left out so the template can only print the groups
  delete data.tenderQuotes;
  delete data.names;
  delete data.tenderLines;

  return queryResponse;
}

export { convert_data };
