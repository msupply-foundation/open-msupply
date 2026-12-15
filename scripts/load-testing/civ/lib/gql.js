// GraphQL requests the way the Solid front end sends them (frontend/src/api/graphql.ts): POST
// /graphql?opName=<name> with { query, variables }, no Authorization header. The session is the
// HttpOnly cookie the authToken response sets; k6's per-VU cookie jar sends it back (the options set
// noCookiesReset so it lasts the whole run).
//
// Documents come from operations.civ.generated.js (built from the HARs) and operations.extra.js.
import http from 'k6/http';
import { Trend, Rate, Counter } from 'k6/metrics';
import { ops as recorded } from '../operations.civ.generated.js';
import { extra } from '../operations.extra.js';
import { config } from './config.js';

const ops = Object.assign({}, extra, recorded);

export const metrics = {
  // Every GraphQL request: transport failures, HTTP errors and GraphQL `errors`. The failure point's
  // "request failures".
  failed: new Rate('gql_failed'),
  // A save the server refused with its own error type (a business rule, not a server failure).
  refused: new Counter('gql_refused'),
  duration: new Trend('gql_duration', true),
  // Opening a response requisition: requisitionDetail and its context together, as the screen waits
  // for them. Tagged size=small|medium|large|huge from the line count the server returned.
  reqOpenMs: new Trend('req_open_ms', true),
  reqOpenSlow: new Rate('req_open_slow'),
  journeyMs: new Trend('journey_ms', true),
  journeys: new Counter('journeys'),
  // How late a journey started against its tab's schedule (s): grows when tabs can't keep up.
  late: new Trend('journey_start_late_s'),
  rereadMs: new Trend('sync_reread_ms', true),
  syncRuns: new Counter('sync_runs'),
  logins: new Counter('tab_logins'),
  loginFailed: new Counter('tab_login_failed'),
  stockUnavailable: new Counter('stock_unavailable'),
};

const HEADERS = { 'Content-Type': 'application/json', 'Accept-Encoding': 'gzip, br' };
const TIMEOUT = '120s';

// Per VU (module state is per VU in k6).
let journey = 'startup';
let lastRequestAt = Date.now();
let sessionLost = false;
const logged = {};
function logOnce(key, msg) {
  if (logged[key]) return;
  logged[key] = true;
  console.warn(msg);
}

// Sets the journey tag on what follows; returns the previous one, to put back.
export const setJourney = name => {
  const prev = journey;
  journey = name;
  return prev;
};
export const msSinceLastRequest = () => Date.now() - lastRequestAt;
export function takeSessionLost() {
  const v = sessionLost;
  sessionLost = false;
  return v;
}

function build(key, variables) {
  const op = ops[key];
  if (!op) throw new Error(`No operation "${key}": record it, or add it to operations.extra.js`);
  return {
    method: 'POST',
    url: `${config.graphqlUrl}?opName=${encodeURIComponent(op.name)}`,
    body: JSON.stringify({ query: op.query, variables: variables || {} }),
    params: { headers: HEADERS, timeout: TIMEOUT, tags: { name: op.name, op: op.name, journey } },
  };
}

// A union result the server returns for a refused save: { __typename: '...Error', error: {...} }.
function refusal(data) {
  if (!data) return null;
  for (const k in data) {
    const v = data[k];
    if (v && typeof v === 'object' && (/Error$/.test(v.__typename || '') || (v.error && v.error.description))) {
      return (v.error && (v.error.description || v.error.__typename)) || v.__typename;
    }
  }
  return null;
}

function record(name, res, opts) {
  lastRequestAt = Date.now();
  const tags = { op: name, journey };
  metrics.duration.add(res.timings.duration, tags);
  if (res.status === 0 || res.status >= 400) {
    metrics.failed.add(true, { ...tags, kind: res.status === 0 ? 'transport' : `http${res.status}` });
    logOnce(`${name}|${res.status}`, `[civ] ${name}: HTTP ${res.status} ${res.error || ''}`);
    return null;
  }
  let body;
  try {
    body = res.json();
  } catch (_e) {
    metrics.failed.add(true, { ...tags, kind: 'not-json' });
    logOnce(`${name}|json`, `[civ] ${name}: response isn't JSON`);
    return null;
  }
  if (body.errors && body.errors.length) {
    const msg = body.errors[0].message || '';
    if (msg === 'Unauthenticated' || /unauthenticated|unauthorised/i.test(msg)) sessionLost = true;
    if (opts.expectError) {
      metrics.failed.add(false, tags);
      return null;
    }
    metrics.failed.add(true, { ...tags, kind: 'graphql' });
    logOnce(`${name}|${msg}`, `[civ] ${name}: ${msg}`);
    return null;
  }
  metrics.failed.add(false, tags);
  const why = refusal(body.data);
  if (why && !opts.expectRefusal) {
    metrics.refused.add(1, tags);
    logOnce(`${name}|refused|${why}`, `[civ] ${name} refused: ${why}`);
  }
  return body.data;
}

// One request. Returns `data`, or null if it failed.
export function gql(key, variables, opts = {}) {
  const r = build(key, variables);
  return record(ops[key].name, http.post(r.url, r.body, r.params), opts);
}

// Requests the screen sends together. calls: [[key, variables], ...]. Returns their data in order,
// and the wall time of the whole batch in `.ms`.
export function gqlBatch(calls, opts = {}) {
  const started = Date.now();
  const responses = http.batch(calls.map(([k, v]) => build(k, v)));
  const out = calls.map(([k], i) => record(ops[k].name, responses[i], opts));
  out.ms = Date.now() - started;
  return out;
}

// The custom translations download each tab makes after a sync run (frontend/src/intl/customTranslations.ts).
export function translations() {
  const res = http.get(`${config.baseUrl}/custom-translations?lng=${config.language}`, {
    headers: { Accept: 'application/json', 'Accept-Encoding': 'gzip, br' },
    timeout: TIMEOUT,
    tags: { name: 'custom-translations', op: 'custom-translations', journey },
  });
  lastRequestAt = Date.now();
  metrics.duration.add(res.timings.duration, { op: 'custom-translations', journey });
  metrics.failed.add(res.status === 0 || res.status >= 500, { op: 'custom-translations', journey });
  return res;
}

export const nodes = conn => (conn && Array.isArray(conn.nodes) ? conn.nodes : []);
