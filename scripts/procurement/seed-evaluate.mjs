// Fills a local open mSupply server with fictional tenders at the Evaluate
// step, in several states, so the step can be tried without planning,
// sourcing and loading quotes by hand. See README.md beside it.
//
//   OMS_USER=… OMS_PASS=… node scripts/procurement/seed-evaluate.mjs
//
// OMS_URL (default http://localhost:8000) and OMS_STORE (default the user's
// default store) are optional. Each run adds a new set; nothing is changed or
// removed.
import { randomUUID } from "node:crypto";

const URL_ = (process.env.OMS_URL ?? "http://localhost:8000").replace(
  /\/$/,
  "",
);
const USER = process.env.OMS_USER;
const PASS = process.env.OMS_PASS;
if (!USER || !PASS) throw new Error("set OMS_USER and OMS_PASS");

let token;
let storeId = process.env.OMS_STORE;

const gql = async (query, variables = {}) => {
  const res = await fetch(`${URL_}/graphql`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (body.errors)
    throw new Error(`${query.slice(0, 50)}: ${JSON.stringify(body.errors)}`);
  return body.data;
};

/** A mutation answering a node or a typed error: throws on the error. */
const mutate = async (name, input, extra = "") => {
  const data = await gql(
    `mutation($storeId: String!, $input: ${name[0].toUpperCase()}${name.slice(1)}Input!) {
       ${name}(storeId: $storeId, input: $input) {
         __typename
         ... on ${errorType(name)} { error { __typename description } }
         ${extra}
       }
     }`,
    { storeId, input },
  );
  const answer = data[name];
  if (answer.error)
    throw new Error(
      `${name}: ${answer.error.__typename} ${answer.error.description}`,
    );
  return answer;
};
const errorType = (name) => `${name[0].toUpperCase()}${name.slice(1)}Error`;

const iso = (days) =>
  `${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 19)}Z`;

// ── Session and reference data ──────────────────────────────────────────────

const login = async () => {
  const data = await gql(
    `query($u: String!, $p: String!) { authToken(username: $u, password: $p) {
       ... on AuthToken { token } ... on AuthTokenError { error { description } } } }`,
    { u: USER, p: PASS },
  );
  token = data.authToken.token;
  if (!token) throw new Error(`login: ${JSON.stringify(data.authToken)}`);
  if (storeId) return;
  const me = await gql(`query { me { ... on UserNode { defaultStore { id code }
    stores { ... on UserStoreConnector { nodes { id code } } } } } }`);
  storeId = me.me.defaultStore?.id ?? me.me.stores.nodes[0]?.id;
};

const items = async (count) => {
  const data = await gql(
    `query($storeId: String!, $first: Int!) {
       items(storeId: $storeId, filter: { isVisible: true, isActive: true, type: { equalTo: STOCK } },
             sort: { key: name }, page: { first: $first }) {
         ... on ItemConnector { nodes { id code name } } } }`,
    { storeId, first: count },
  );
  return data.items.nodes;
};

const currencies = async () => {
  const data = await gql(
    `query { currencies(filter: { isActive: true }) { ... on CurrencyConnector { nodes { id code isHomeCurrency } } } }`,
  );
  const nodes = data.currencies.nodes;
  const home = nodes.find((c) => c.isHomeCurrency);
  const other = nodes.find((c) => !c.isHomeCurrency && c.code.trim());
  return { home: home.code, other: other?.code ?? home.code };
};

// ── A tender ────────────────────────────────────────────────────────────────

const createTender = async ({
  description,
  sourcingType = "COMPETITIVE",
  method = "RFQ",
}) => {
  const id = randomUUID();
  const node = await mutate(
    "insertTender",
    {
      id,
      description,
      sourcingType,
      method: sourcingType === "COMPETITIVE" ? method : null,
    },
    "... on TenderNode { id number }",
  );
  return { id, number: node.number };
};

const addLine = async (tenderId, item, line) => {
  const id = randomUUID();
  await mutate("insertTenderLine", {
    id,
    tenderId,
    itemId: item.id,
    quantity: line.quantity,
    supplyConditions: line.supplyConditions ?? null,
  });
  return id;
};

const invite = async (tenderId, count) => {
  const data = await gql(
    `query($storeId: String!, $tenderId: String!, $first: Int!) {
       tenderInvitableSuppliers(storeId: $storeId, tenderId: $tenderId, page: { first: $first }) {
         ... on TenderInvitableSupplierConnector { nodes { id name } } } }`,
    { storeId, tenderId, first: count },
  );
  const suppliers = data.tenderInvitableSuppliers.nodes.map((s) => ({
    id: randomUUID(),
    nameId: s.id,
    name: s.name,
  }));
  if (!suppliers.length)
    throw new Error("the store has no suppliers to invite");
  await mutate("insertTenderSuppliers", {
    tenderId,
    suppliers: suppliers.map(({ id, nameId }) => ({ id, nameId })),
  });
  return suppliers;
};

const plan = (id, deadlineDays) =>
  mutate("updateTender", {
    id,
    incoterm: { value: "CIF" },
    plannedAdvertisementDatetime: { value: iso(-14) },
    responseDeadlineDatetime: { value: iso(deadlineDays) },
    term: { value: "ONE_OFF" },
  });

const move = (name, id) => mutate(name, { id });

/** The quote template's headings, columns A to T (quote_template/layout.rs). */
const HEADINGS = [
  "Line#",
  "Internal Line ID",
  "Item Code#",
  "Item Name",
  "Product Specifications",
  "Requested Number of Packs",
  "Requested Pack Size",
  "Requested Total Qty",
  "Conditions",
  "Units",
  "Offered Number of Packs",
  "Offered Pack Size",
  "Offered price per pack",
  "Currency",
  "Product expiry",
  "Delivery Time",
  "Manufacturer",
  "Method of delivery",
  "Supplier Identifier [Inventory item code / name]",
  "Comments",
];

/** A quote row of the returned template (quote_template/layout.rs). */
const quoteRow = (lineId, q) => {
  const row = Array(HEADINGS.length).fill("");
  const set = (column, value) => (row[column - 1] = value ?? "");
  set(2, lineId);
  set(11, String(q.packs));
  set(12, String(q.packSize));
  set(13, String(q.price));
  set(14, q.currency);
  set(15, q.shelfLife);
  set(16, q.deliveryTime);
  set(17, q.maker);
  set(18, q.method);
  set(19, q.ref);
  set(20, q.comment);
  return row;
};

const csvCell = (value) =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

const loadQuotes = async (tenderId, supplier, rows) => {
  // The supplier's id in E4, the tender's in E5, the headings on row 10 and
  // the quotes from row 11.
  const sheet = Array.from({ length: 10 }, () =>
    Array(HEADINGS.length).fill(""),
  );
  sheet[3][3] = "Supplier ID :";
  sheet[3][4] = supplier.id;
  sheet[4][3] = "Tender ID :";
  sheet[4][4] = tenderId;
  sheet[9] = [...HEADINGS];
  const csv = [...sheet, ...rows]
    .map((r) => r.map(csvCell).join(","))
    .join("\r\n");
  const form = new FormData();
  form.append(
    "file",
    new Blob([csv], { type: "text/csv" }),
    `${supplier.name} quote.csv`,
  );
  const res = await fetch(
    `${URL_}/tender_returned_quote_template/${storeId}/${supplier.id}?timezoneOffset=0`,
    {
      method: "POST",
      body: form,
      headers: { authorization: `Bearer ${token}` },
    },
  );
  const text = await res.text();
  if (res.status !== 200)
    throw new Error(`load quotes for ${supplier.name}: ${res.status} ${text}`);
  return JSON.parse(text).quoteIds;
};

const judge = (tenderId, id, change) =>
  mutate("evaluateTenderQuote", { tenderId, id, ...change });

const finalise = (id) =>
  mutate("finaliseTender", {
    id,
    reason: "OTHER",
    comment: "Seeded tender, finalised for testing",
  });

// ── The bids ────────────────────────────────────────────────────────────────

/**
 * Four suppliers' bids for a line asking for `packs` of `packSize`: one as
 * asked, one in another pack size and short, one with too little shelf life in
 * the other currency, one with an expiry date and a long delivery.
 */
const bidsFor = (line, cur, index) => {
  const total = line.quantity.packSize * line.quantity.numberOfPacks;
  const base = 0.4 + index * 0.35;
  return [
    {
      ref: `PPS-${101 + index}`,
      packs: line.quantity.numberOfPacks,
      packSize: line.quantity.packSize,
      price: (base * line.quantity.packSize).toFixed(2),
      currency: cur.home,
      shelfLife: "24 months",
      maker: "Cipla",
      deliveryTime: "8 weeks",
      method: "Sea",
      comment: "Stock available now; price held for 90 days.",
    },
    {
      ref: `JEL-${201 + index}`,
      packs: Math.floor((total / (line.quantity.packSize * 2)) * 0.8) || 1,
      packSize: line.quantity.packSize * 2,
      price: (base * 0.85 * line.quantity.packSize * 2).toFixed(2),
      currency: cur.home,
      shelfLife: "36 months",
      maker: "Aspen",
      deliveryTime: "3 weeks",
      method: "Air",
      comment: "Can supply 80% now, the rest next quarter.",
    },
    {
      ref: "",
      packs: line.quantity.numberOfPacks,
      packSize: line.quantity.packSize,
      price: (base * 0.6 * line.quantity.packSize).toFixed(2),
      currency: cur.other,
      shelfLife: "12 months",
      maker: "Sandoz",
      deliveryTime: "12 weeks",
      method: "Sea",
      comment: "",
    },
    {
      ref: `AHS-${401 + index}`,
      packs: line.quantity.numberOfPacks,
      packSize: line.quantity.packSize,
      price: (base * 1.3 * line.quantity.packSize).toFixed(2),
      currency: cur.home,
      shelfLife: "Exp 31/03/2029",
      maker: "Pfizer",
      deliveryTime: "About 3 months",
      method: "Road",
      comment: "Batch already made; expiry as stated.",
    },
  ];
};

const LINES = [
  {
    quantity: { packSize: 50, numberOfPacks: 80 },
    supplyConditions:
      "Delivery within 3 months of the order. Minimum 18 months shelf life on delivery.",
  },
  {
    quantity: { packSize: 100, numberOfPacks: 40 },
    supplyConditions: "At least 24 months shelf life remaining on arrival.",
  },
  {
    quantity: { packSize: 10, numberOfPacks: 200 },
    supplyConditions: "Store below 25°C.",
  },
  // A line no supplier bid on: the pager passes over it.
  { quantity: { packSize: 1, numberOfPacks: 500 } },
];

/** A tender advertised to `suppliers` with `lines`, its bids loaded. */
const seedTender = async (spec, cur, stock) => {
  const tender = await createTender(spec);
  const lineIds = [];
  for (const [index, line] of spec.lines.entries())
    lineIds.push(await addLine(tender.id, stock[index % stock.length], line));
  const suppliers = await invite(tender.id, spec.suppliers);
  await plan(tender.id, spec.deadlineDays ?? -1);
  await move("confirmTender", tender.id);
  await move("markTenderAsSent", tender.id);
  // quotes[line][bid] = quote id. With fewer suppliers than bids, the last
  // supplier sends the rest, so every line has each kind of bid.
  const quotes = spec.lines.map(() => []);
  const bidsPerLine = spec.sourcingType === "DIRECT_CONTRACTING" ? 1 : 4;
  for (const [s, supplier] of suppliers.entries()) {
    const rows = [];
    const placed = [];
    for (const [l, line] of spec.lines.entries()) {
      if (l >= spec.quotedLines) continue;
      for (let b = 0; b < bidsPerLine; b++) {
        if (Math.min(b, suppliers.length - 1) !== s) continue;
        rows.push(quoteRow(lineIds[l], bidsFor(line, cur, l)[b]));
        placed.push([l, b]);
      }
    }
    if (!rows.length) continue;
    const ids = await loadQuotes(tender.id, supplier, rows);
    ids.forEach((id, i) => {
      const [l, b] = placed[i];
      quotes[l][b] = id;
    });
  }
  return { ...tender, lineIds, suppliers, quotes };
};

// ── The scenarios ───────────────────────────────────────────────────────────

const main = async () => {
  await login();
  const cur = await currencies();
  const stock = await items(4);
  if (stock.length < 4)
    throw new Error("the store needs four visible stock items");
  console.log(`store ${storeId}, home ${cur.home}, other ${cur.other}`);
  const made = [];

  // 1. Bids in, nothing judged: an RFT (says "bids"), price blind.
  made.push([
    "Responses received, nothing judged (RFT)",
    await seedTender(
      {
        description: "Seed · Essential medicines, bids to judge",
        method: "RFT",
        suppliers: 4,
        lines: LINES,
        quotedLines: 3,
      },
      cur,
      stock,
    ),
  ]);

  // 2. Part-way through: line 1 judged with the dearest acceptable bid
  //    preferred; line 2 partly judged with comments; line 3 ranked by hand.
  const t2 = await seedTender(
    {
      description: "Seed · Lab and clinic supplies, evaluation under way",
      suppliers: 4,
      lines: LINES,
      quotedLines: 3,
    },
    cur,
    stock,
  );
  const [l1, l2, l3] = t2.quotes;
  await judge(t2.id, l1[0], { evaluationOutcome: "ACCEPTABLE" });
  await judge(t2.id, l1[1], {
    evaluationOutcome: "DISQUALIFIED",
    evaluatorComment: {
      value:
        "Pack size differs from requested; Incomplete quote: follow up with supplier",
    },
  });
  await judge(t2.id, l1[2], {
    evaluationOutcome: "ACCEPTABLE",
    evaluatorComment: {
      value: "Shelf life too short — check with the supplier before ordering.",
    },
  });
  await judge(t2.id, l1[3], {
    isPreferred: true,
    evaluatorComment: {
      value:
        "Expiry date confirmed in writing; preferred for the delivery schedule.",
    },
  });
  await judge(t2.id, l2[0], {
    evaluationOutcome: "ACCEPTABLE",
    evaluatorComment: { value: "Meets specification" },
  });
  await judge(t2.id, l2[2], {
    evaluationOutcome: "DISQUALIFIED",
    evaluatorComment: { value: "Shelf life too short" },
  });
  for (const id of l3)
    await judge(t2.id, id, { evaluationOutcome: "ACCEPTABLE" });
  await judge(t2.id, l3[3], { rank: 1 });
  made.push([
    "Evaluation under way: a preferred bid, comments, a line ranked by hand",
    t2,
  ]);

  // 3. Quotes in before the deadline: evaluating waits for it.
  made.push([
    "Responses received, deadline still ahead (read only until then)",
    await seedTender(
      {
        description: "Seed · Vaccines, quotes in before the deadline",
        suppliers: 3,
        lines: LINES.slice(0, 2),
        quotedLines: 2,
        deadlineDays: 5,
      },
      cur,
      stock,
    ),
  ]);

  // 4. Direct contracting: one supplier, acceptable or not.
  made.push([
    "Direct contracting",
    await seedTender(
      {
        description: "Seed · Insulin, direct contract",
        sourcingType: "DIRECT_CONTRACTING",
        suppliers: 1,
        lines: LINES.slice(0, 2),
        quotedLines: 2,
      },
      cur,
      stock,
    ),
  ]);

  // 5. Finalised after judging: everything read only.
  const t5 = await seedTender(
    {
      description: "Seed · Syringes and needles, finalised",
      suppliers: 3,
      lines: LINES.slice(0, 1),
      quotedLines: 1,
    },
    cur,
    stock,
  );
  await judge(t5.id, t5.quotes[0][0], {
    isPreferred: true,
    evaluatorComment: { value: "Meets specification" },
  });
  await judge(t5.id, t5.quotes[0][1], { evaluationOutcome: "DISQUALIFIED" });
  await judge(t5.id, t5.quotes[0][2], { evaluationOutcome: "ACCEPTABLE" });
  await finalise(t5.id);
  made.push(["Finalised", t5]);

  for (const [what, t] of made)
    console.log(
      `#${t.number}  ${what}\n     /${storeId}/replenishment/procurement/${t.id}?tab=evaluate`,
    );
};

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
