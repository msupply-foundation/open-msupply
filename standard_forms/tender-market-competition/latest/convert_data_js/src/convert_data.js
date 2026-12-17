const isNumber = value => typeof value === 'number' && Number.isFinite(value);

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

// A count from SQL: a number, or text where the database returns a big
// integer as text
function asCount(value) {
  const count = isNumber(value) ? value : Number(value);
  return Number.isFinite(count) ? count : 0;
}

function convert_data(queryResponse) {
  const data = queryResponse.data || {};
  const tender = data.tender || {};
  const lines = asArray((data.tenderLines || {}).nodes);

  const countsByLine = {};
  asArray(data.lineCompetition).forEach(row => {
    countsByLine[row.tender_line_id] = row;
  });

  const rows = lines
    .map(line => {
      const counts = countsByLine[line.id] || {};
      return {
        lineNumber: line.lineNumber,
        itemCode: line.itemCode || '',
        itemName: line.itemName || '',
        suppliersQuoting: asCount(counts.suppliers_quoting),
        quoteCount: asCount(counts.quote_count),
      };
    })
    .sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0));

  data.marketCompetition = {
    number: tender.number,
    description: tender.description || '',
    rows,
    // The foot: the lines with no supplier, one supplier, and two or more
    // suppliers quoting
    noSupplierLines: rows.filter(row => row.suppliersQuoting === 0).length,
    oneSupplierLines: rows.filter(row => row.suppliersQuoting === 1).length,
    twoOrMoreSupplierLines: rows.filter(row => row.suppliersQuoting >= 2)
      .length,
  };
  delete data.tenderLines;
  delete data.lineCompetition;

  return queryResponse;
}

export { convert_data };
