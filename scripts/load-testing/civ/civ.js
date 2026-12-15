// CIV central load test (#3124): step the load up, 1x CIV's busiest hour, then 2x, 3x, 5x ... until
// central fails. Each virtual user is one open browser tab. README.md says how to run it.
//
//   k6 run -e BASE_URL=https://<server> civ.js                     the step-up run
//   k6 run -e BASE_URL=... -e MODE=smoke -e READ_ONLY=true civ.js  one tab, each journey once
import http from 'k6/http';
import ws from 'k6/ws';
import exec from 'k6/execution';
import { sleep } from 'k6';
import { config, passwordFor } from './lib/config.js';
import { journeyRates, notSent, rateReport, NEEDS } from './lib/rates.js';
import { syncSchedule, tabStages, totalMs, stepMs, stepTag } from './lib/clock.js';
import { openTab, workUntilEnd, eachJourneyOnce, tab } from './lib/tab.js';
import { syncInfoUpdated } from './operations.extra.js';
import { dispense, patientLookup, openPrescription } from './journeys/dispensing.js';
import { outbound, openOutbound } from './journeys/shipments.js';
import { itemList, stocktakeOpen, stocktakeCount } from './journeys/stock.js';
import { requisition, internalOrder } from './journeys/requisitions.js';

const JOURNEYS = { dispense, patientLookup, openPrescription, outbound, openOutbound, itemList, stocktakeOpen, stocktakeCount, requisition, internalOrder };
const SAVING = ['dispense', 'outbound'];

// --- options

const EMIT = ['p(95)>=0']; // always passes: makes k6 keep the tagged slice for the summary

function thresholds() {
  const t = {};
  for (const m of config.steps) {
    const step = stepTag(m);
    const abort = { abortOnFail: config.abortOnFail, delayAbortEval: '60s' };
    // The proposed failure point (plan comment 7715421525), as far as k6 can see it:
    // requests failing ...
    t[`gql_failed{step:${step}}`] = [Object.assign({ threshold: `rate<${config.failRate}` }, abort)];
    // ... and more than 1 in 20 openings of a ~50-line requisition over 3 s. Judged in the summary,
    // not as a k6 threshold, because it needs enough openings to mean anything (REQ_OPEN_MIN): the
    // 16 Dec trial had 10 at 3x, so one slow opening failed the step.
    t[`req_open_slow{step:${step},size:small}`] = ['rate>=0'];
    // For the per-step table only.
    t[`req_open_ms{step:${step},size:small}`] = EMIT;
    t[`gql_duration{step:${step}}`] = EMIT;
    t[`sync_reread_ms{step:${step}}`] = EMIT;
    t[`journey_start_late_s{step:${step}}`] = EMIT;
  }
  return t;
}

function scenarios() {
  if (config.mode === 'smoke') {
    return { smoke: { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'smoke', maxDuration: '20m' } };
  }
  const s = {
    tabs: { executor: 'ramping-vus', startVUs: 0, stages: tabStages(), gracefulRampDown: '30s', gracefulStop: '60s', exec: 'openTabAndWork' },
  };
  if (config.liveSyncWs) {
    s.liveSync = { executor: 'ramping-vus', startVUs: 0, stages: tabStages(), gracefulRampDown: '10s', gracefulStop: '20s', exec: 'liveSync' };
  }
  return s;
}

export const options = {
  scenarios: scenarios(),
  thresholds: config.mode === 'smoke' ? {} : thresholds(),
  noCookiesReset: true, // a tab stays logged in
  setupTimeout: '10m',
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max', 'count'],
  // Store and record ids aren't worth a tag value each; `name` is the operation.
  systemTags: ['status', 'method', 'name', 'group', 'check', 'error', 'error_code', 'scenario', 'expected_response'],
};

// --- setup: check the accounts, log each in once (for the websockets), build the sync schedule

function loginCookie(account) {
  const op = 'query authToken($username: String!, $password: String!) { authToken(username: $username, password: $password) { __typename } }';
  const res = http.post(
    `${config.graphqlUrl}?opName=authToken`,
    JSON.stringify({ query: op, variables: { username: account.username, password: passwordFor(account) } }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'setup-login' } }
  );
  let typename = null;
  try {
    typename = res.json().data.authToken.__typename;
  } catch (_e) {
    /* reported below */
  }
  if (typename !== 'AuthToken') return null;
  const parts = [];
  for (const name in res.cookies) for (const c of res.cookies[name]) parts.push(`${c.name}=${c.value}`);
  return parts.join('; ');
}

export function setup() {
  const tabs1x = config.mode === 'smoke' ? 1 : Math.round(config.tabsAt1x * config.steps[0]);
  console.log(`[civ] ${config.baseUrl}, profile ${config.profile}, ${config.accounts.length} accounts, ${config.stores.length} stores described`);
  console.log(`[civ] journeys per hour at 1x (${config.profile} busiest hour), over ${tabs1x} tabs:\n${rateReport(tabs1x)}`);

  // Log in only the accounts the largest step's tabs use (tab i uses account i mod A): each login is
  // a cost-12 bcrypt check on the server, and all 1,000 would take minutes before the test starts.
  const maxTabs = config.mode === 'smoke' ? 1 : Math.round(config.tabsAt1x * Math.max(...config.steps));
  const used = Math.min(config.accounts.length, maxTabs);
  console.log(`[civ] logging in ${used} of ${config.accounts.length} accounts`);
  const cookies = [];
  const bad = [];
  for (let i = 0; i < used; i++) {
    const a = config.accounts[i];
    if (!passwordFor(a)) {
      bad.push(`${a.username} (no password: set it in the accounts file or OMS_PASS)`);
      continue;
    }
    const c = loginCookie(a);
    if (c) cookies.push(c);
    else bad.push(a.username);
  }
  if (bad.length) throw new Error(`These accounts didn't log in: ${bad.join(', ')}`);

  const sched = config.mode === 'smoke' ? { ends: [], presses: [] } : syncSchedule();
  const t0 = Date.now();
  if (config.mode !== 'smoke') {
    const windows = config.steps.map((m, i) => ({
      step: stepTag(m),
      tabs: Math.round(config.tabsAt1x * m),
      from: new Date(t0 + i * stepMs()).toISOString(),
      to: new Date(t0 + (i + 1) * stepMs()).toISOString(),
    }));
    console.log(`[civ] RUN START ${new Date(t0).toISOString()}; ${sched.ends.length} sync runs, ${sched.presses.length} Sync Now presses`);
    for (const w of windows) console.log(`[civ] step ${w.step}: ${w.tabs} tabs, ${w.from} - ${w.to}`);
    return { t0, syncEnds: sched.ends, presses: sched.presses.length, windows, cookies };
  }
  return { t0, syncEnds: [], cookies };
}

// --- scenarios

// One tab, from the moment it opens to the end of the run. The tab's number is the order it opened
// in (its first and only iteration), so tabs map onto accounts and stores the same way every run.
export function openTabAndWork(data) {
  const index = exec.scenario.iterationInTest;
  if (!openTab(data, JOURNEYS, index)) return;
  workUntilEnd(JOURNEYS);
  // Nothing more to do: idle until the scenario stops this VU.
  while (Date.now() < data.t0 + totalMs() + 60000) sleep(5);
}

export function smoke(data) {
  if (!openTab(data, JOURNEYS, 0)) throw new Error('smoke: the log-in failed');
  const names = (config.journeys.length ? config.journeys : Object.keys(JOURNEYS)).filter(
    j => NEEDS[j](tab.store) && !(config.readOnly && SAVING.includes(j))
  );
  console.log(`[civ] smoke: store ${tab.storeId}, journeys ${names.join(', ')}${config.readOnly ? ' (read-only)' : ''}`);
  eachJourneyOnce(JOURNEYS, names);
}

// The live sync-status websocket every logged-in tab holds (frontend/src/api/syncStore.ts): a ping
// every 15 s (SUBSCRIPTION_PING_INTERVAL_MS). Uses setup()'s sessions, one per account, so it adds no
// logins. k6/ws holds the VU while the socket is open, hence its own scenario.
export function liveSync(data) {
  const endAt = data.t0 + totalMs() - 5000;
  if (!data.cookies || data.cookies.length === 0 || endAt - Date.now() < 5000) {
    sleep(5);
    return;
  }
  const cookie = data.cookies[exec.scenario.iterationInTest % data.cookies.length];
  const url = config.graphqlUrl.replace(/^http/, 'ws') + '/ws';
  ws.connect(url, { headers: { Cookie: cookie, 'Sec-WebSocket-Protocol': 'graphql-transport-ws' }, tags: { name: 'syncInfoUpdated' } }, socket => {
    socket.on('open', () => socket.send(JSON.stringify({ type: 'connection_init', payload: {} })));
    socket.on('message', raw => {
      let msg = {};
      try {
        msg = JSON.parse(raw);
      } catch (_e) {
        return;
      }
      if (msg.type === 'connection_ack') {
        socket.send(JSON.stringify({ id: '1', type: 'subscribe', payload: { query: syncInfoUpdated } }));
      } else if (msg.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong' }));
      }
    });
    socket.setInterval(() => socket.send(JSON.stringify({ type: 'ping' })), 15000);
    socket.setTimeout(() => socket.close(), Math.max(1000, endAt - Date.now()));
  });
  while (Date.now() < endAt + 10000) sleep(5);
}

// --- summary: one line per step, and the step it failed at

const val = (m, k) => (m && m.values && typeof m.values[k] === 'number' ? m.values[k] : null);
const fmt = (x, d = 0) => (x === null ? '-' : x.toFixed(d));
const failedThresholds = m => (m && m.thresholds ? Object.values(m.thresholds).some(t => !t.ok) : false);

export function handleSummary(data) {
  const m = data.metrics;
  const lines = [];
  lines.push('');
  lines.push(`CIV central step-up: ${config.baseUrl}, profile ${config.profile}, ${config.tabsAt1x} tabs at 1x`);
  lines.push('step   requests  failed%  req50 p95 ms  req50 >3s% (of n)  reread p95 ms  start late p95 s  verdict');
  let failsAt = null;
  if (config.mode !== 'smoke') {
    for (const x of config.steps) {
      const s = stepTag(x);
      const reqs = val(m[`gql_duration{step:${s}}`], 'count');
      const failed = m[`gql_failed{step:${s}}`];
      const slow = m[`req_open_slow{step:${s},size:small}`];
      const opens = (val(slow, 'passes') || 0) + (val(slow, 'fails') || 0);
      const slowShare = val(slow, 'rate');
      const tooFewOpens = opens < config.reqOpenMin;
      const bad = failedThresholds(failed) || (!tooFewOpens && slowShare !== null && slowShare >= config.reqOpenSlowShare);
      if (bad && failsAt === null) failsAt = x;
      lines.push(
        [
          s.padEnd(6),
          fmt(reqs).padStart(8),
          fmt(val(failed, 'rate') === null ? null : val(failed, 'rate') * 100, 2).padStart(8),
          fmt(val(m[`req_open_ms{step:${s},size:small}`], 'p(95)')).padStart(13),
          `${fmt(slowShare === null ? null : slowShare * 100, 1)} (${opens}${tooFewOpens ? ', too few' : ''})`.padStart(18),
          fmt(val(m[`sync_reread_ms{step:${s}}`], 'p(95)')).padStart(14),
          fmt(val(m[`journey_start_late_s{step:${s}}`], 'p(95)'), 1).padStart(17),
          reqs ? (bad ? '  FAILED' : '  ok') : '  not reached',
        ].join(' ')
      );
    }
    lines.push('');
    lines.push(failsAt === null ? 'Did not fail at any step k6 can see.' : `Fails at ${failsAt}x CIV's busiest hour (first step over a k6 threshold).`);
    lines.push("Not seen by k6: 'DB pool exhausted' warnings and waits in the server log, and sync-run length: check capture/ output for the same step windows.");
  }
  lines.push(`Sync runs fired: ${val(m.sync_runs, 'count') || 0}; logins: ${val(m.tab_logins, 'count') || 0}, failed: ${val(m.tab_login_failed, 'count') || 0}; refused saves: ${val(m.gql_refused, 'count') || 0}; no stock to issue: ${val(m.stock_unavailable, 'count') || 0}`);
  const notRun = notSent().map(x => `${x.id} (${x.perHour}/h: ${x.why})`);
  if (notRun.length) lines.push(`Not sent: ${notRun.join('; ')}`);
  lines.push('');
  const text = lines.join('\n');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const setupData = Object.assign({}, data.setup_data || {});
  delete setupData.cookies; // sessions, not for a file
  return {
    stdout: text,
    [`${config.outputDir}/civ-${config.mode}-${stamp}.json`]: JSON.stringify(
      { config: { baseUrl: config.baseUrl, profile: config.profile, steps: config.steps, stepMinutes: config.stepMinutes, tabsAt1x: config.tabsAt1x, readOnly: config.readOnly }, rates: journeyRates(), failsAt, setup: setupData, metrics: data.metrics },
      null,
      1
    ),
  };
}
