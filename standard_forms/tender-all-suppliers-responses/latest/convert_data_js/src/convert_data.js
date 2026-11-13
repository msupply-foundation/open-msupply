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

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const lower = text => (text || '').toLowerCase();

// A supplier's quotes in line-number order, its quotes on one line by
// manufacturer, then brand name, then a fixed order
const byLine = (a, b) =>
  (a.lineNumber || 0) - (b.lineNumber || 0) ||
  compareText(lower(a.manufacturer), lower(b.manufacturer)) ||
  compareText(lower(a.brandName), lower(b.brandName)) ||
  compareText(a.id || '', b.id || '');

// One of the supplier's quotes: its line, then every detail of the quote, in
// the quote's own currency
function quoteRow(quote) {
  return {
    lineNumber: quote.lineNumber,
    itemCode: quote.itemCode || '',
    itemName: quote.itemName || '',
    supplierReference: quote.supplierReference || '',
    offeredNumberOfPacksText: formatQuantity(quote.offeredNumberOfPacks),
    offeredPackSizeText: formatQuantity(quote.offeredPackSize),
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

const count = value => (isNumber(value) ? value : 0);

function convert_data(queryResponse) {
  const data = queryResponse.data || {};
  const args = queryResponse.arguments || {};
  const tender = data.tender || {};
  const invited = asArray((data.tenderSuppliers || {}).nodes);
  const quotes = asArray((data.tenderQuotes || {}).nodes);

  // The supplier option: one invited supplier, or every one when none is
  // chosen
  const supplierId =
    typeof args.supplierId === 'string' && args.supplierId !== ''
      ? args.supplierId
      : null;
  const shown = supplierId
    ? invited.filter(
        supplier => supplier.supplier && supplier.supplier.id === supplierId
      )
    : invited;

  const suppliers = shown
    .map(supplier => {
      const counts = supplier.counts || {};
      return {
        supplierName: (supplier.supplier && supplier.supplier.name) || '',
        dateSent: supplier.dateSent || null,
        dateResponded: supplier.dateResponded || null,
        supplierReference: supplier.supplierReference || '',
        validUntilDate: supplier.validUntilDate || null,
        linesQuoted: count(counts.linesBid),
        quoteCount: count(counts.quotes),
        quotes: quotes
          .filter(quote => quote.tenderSupplierId === supplier.id)
          .sort(byLine)
          .map(quoteRow),
      };
    })
    // tenderSuppliers returns them in this order too; sorting here keeps it
    // whatever order they arrive in
    .sort((a, b) => compareText(lower(a.supplierName), lower(b.supplierName)));

  // The chosen supplier's name comes from the name itself, so it is shown for a
  // supplier that isn't invited
  const chosenName = asArray((data.names || {}).nodes).find(
    name => name.id === supplierId
  );

  data.supplierResponses = {
    number: tender.number,
    description: tender.description || '',
    responseDeadlineDatetime: tender.responseDeadlineDatetime || null,
    isOneSupplier: supplierId !== null,
    supplierName: supplierId
      ? (chosenName && chosenName.name) ||
        (suppliers[0] && suppliers[0].supplierName) ||
        ''
      : '',
    suppliers,
  };
  // The raw data is left out so the template can only print the suppliers
  delete data.tenderSuppliers;
  delete data.tenderQuotes;
  delete data.names;

  return queryResponse;
}

export { convert_data };
