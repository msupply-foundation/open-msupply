const DEFAULT_EARLIER_TENDERS = 5;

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

// A number from SQL: a number, or text where the database returns a big
// integer as text
function asNumber(value) {
  const number = isNumber(value) ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

// The database's date and time, in UTC with no offset ('2026-03-01 10:00:00'
// on SQLite, '2026-03-01T10:00:00' on Postgres), as RFC 3339, so the template
// can show it in the reader's time zone
function asUtcDatetime(value) {
  if (typeof value !== 'string' || value === '') return '';
  const text = value.replace(' ', 'T');
  return /(Z|[+-]\d\d:?\d\d)$/.test(text) ? text : `${text}Z`;
}

// How many earlier tenders the option asks for: 5 when it isn't given (nothing,
// null, blank or not a number), at least 1 (the option's minimum), and a whole
// number, rounded down
function earlierTenderLimit(value) {
  if (value === null || value === undefined || value === '') {
    return DEFAULT_EARLIER_TENDERS;
  }
  const limit = Number(value);
  if (!Number.isFinite(limit)) return DEFAULT_EARLIER_TENDERS;
  return Math.max(1, Math.floor(limit));
}

function convert_data(queryResponse) {
  const data = queryResponse.data || {};
  const args = queryResponse.arguments || {};
  const tender = data.tender || {};
  const lines = asArray((data.tenderLines || {}).nodes)
    .slice()
    .sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0));

  const thisTender = {};
  asArray(data.thisTenderCompetition).forEach(row => {
    thisTender[row.item_id] = asNumber(row.suppliers_quoting);
  });

  // The earlier tenders, latest first, as many as the option asks for. Each
  // holds how many suppliers quoted for each of its items on this tender.
  const limit = earlierTenderLimit(args.earlierTenders);
  const earlierTenders = [];
  const earlierById = {};
  asArray(data.earlierTenderCompetition).forEach(row => {
    let earlier = earlierById[row.tender_id];
    if (!earlier) {
      earlier = {
        id: row.tender_id,
        number: asNumber(row.tender_number),
        advertisedDatetime: asUtcDatetime(row.advertised_datetime),
        suppliersQuoting: {},
      };
      earlierById[row.tender_id] = earlier;
      earlierTenders.push(earlier);
    }
    earlier.suppliersQuoting[row.item_id] = asNumber(row.suppliers_quoting);
  });
  earlierTenders.sort(
    (a, b) =>
      (a.advertisedDatetime < b.advertisedDatetime
        ? 1
        : a.advertisedDatetime > b.advertisedDatetime
          ? -1
          : 0) || b.number - a.number
  );
  const shown = earlierTenders.slice(0, limit);

  // One row for each item, in the order of its first line on the tender
  const seen = {};
  const rows = [];
  lines.forEach(line => {
    if (seen[line.itemId]) return;
    seen[line.itemId] = true;
    rows.push({
      itemCode: line.itemCode || '',
      itemName: line.itemName || '',
      thisTender: thisTender[line.itemId] || 0,
      // Blank for an earlier tender that didn't have the item
      earlier: shown.map(earlier =>
        line.itemId in earlier.suppliersQuoting
          ? String(earlier.suppliersQuoting[line.itemId])
          : ''
      ),
    });
  });

  data.competitionTrends = {
    number: tender.number,
    description: tender.description || '',
    earlierTenderLimit: limit,
    earlierTenders: shown.map(earlier => ({
      number: earlier.number,
      advertisedDatetime: earlier.advertisedDatetime,
    })),
    rows,
  };
  delete data.tenderLines;
  delete data.thisTenderCompetition;
  delete data.earlierTenderCompetition;

  return queryResponse;
}

export { convert_data };
