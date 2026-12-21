// One virtual user is one open browser tab: it logs in with its own account, loads the app (the
// start-up requests every page load sends), then works through journeys on its own schedule. Between
// and during journeys it does what an open tab does in the background:
//   - refreshToken when it has sent nothing for REFRESH_IDLE_SECONDS (the Solid front end sends it
//     when no GraphQL call went out for the user's tokenRefreshIntervalSeconds: 41 an hour on an
//     idle tab, #3124 comment of 14 Dec)
//   - the re-read after each sync run, at the same instant as every other tab (lib/clock.js)
// The live-sync websocket every tab holds is the liveSync scenario (k6/ws blocks a VU while open).
import { sleep } from 'k6';
import exec from 'k6/execution';
import { config, passwordFor } from './config.js';
import { gql, gqlBatch, translations, metrics, msSinceLastRequest, takeSessionLost, setJourney } from './gql.js';
import { multiplierAt, stepTag, totalMs } from './clock.js';
import { tabAccount, tabRates } from './rates.js';
import { expGap, weighted, between } from './random.js';
import { typingPlan } from './typing.js';

// Per VU.
export const tab = {
  index: 0,
  account: null,
  storeId: null,
  store: null,
  t0: 0,
  endAt: 0,
  syncEnds: [],
  nextSync: 0, // index into syncEnds
  loggedIn: false,
};

function setStepTag() {
  const m = config.mode === 'smoke' ? 1 : multiplierAt(tab.t0);
  const tags = (exec.vu.metrics && exec.vu.metrics.tags) || exec.vu.tags;
  tags.step = stepTag(m);
  return m;
}

// --- background traffic

// What every tab sends when a sync run ends, on 3.5.0's Solid front end (frontend/src/api/syncStore.ts,
// onRunCompleted): the user (checkAuth -> me), the store's preferences and permissions (storeContext),
// the master-list cache, and the custom translations. Fired together, as the browser does.
export function reRead() {
  const prev = setJourney('sync-reread');
  const started = Date.now();
  gqlBatch([
    ['me', {}],
    ['storeContext', { storeId: tab.storeId }],
    ['masterLists', { storeId: tab.storeId, filter: { existsForStoreId: { equalTo: tab.storeId } } }],
  ]);
  translations();
  metrics.rereadMs.add(Date.now() - started);
  setJourney(prev);
}

// Sleep until `until` (epoch ms), doing the background work that falls due meanwhile.
export function pauseUntil(until) {
  for (;;) {
    setStepTag();
    const now = Date.now();
    if (now >= until || now >= tab.endAt) return;
    let wake = until;
    const syncAt = tab.syncEnds[tab.nextSync] !== undefined ? tab.t0 + tab.syncEnds[tab.nextSync] : Infinity;
    const refreshAt = now + Math.max(0, config.refreshIdleSeconds * 1000 - msSinceLastRequest());
    wake = Math.min(wake, syncAt, refreshAt, tab.endAt);
    if (wake > now) sleep((wake - now) / 1000);
    const t = Date.now();
    if (t >= syncAt) {
      tab.nextSync++;
      if (tab.loggedIn) reRead();
      // One tab counts the runs, so the summary says how many there were.
      if (tab.index === 0) metrics.syncRuns.add(1);
    }
    if (tab.loggedIn && msSinceLastRequest() >= config.refreshIdleSeconds * 1000) {
      const prev = setJourney('idle');
      gql('refreshToken', {});
      setJourney(prev);
    }
    if (takeSessionLost()) startUp();
  }
}
export const pauseFor = seconds => pauseUntil(Date.now() + seconds * 1000);

// A person's pause between steps: uniform in [min, max] seconds, times THINK_SCALE.
export const think = (min, max) => {
  if (config.thinkScale > 0) pauseFor(between(min, max) * config.thinkScale);
};

// Typing into a search box that waits `waitMs` after a key (lib/typing.js says how much is typed and
// how fast, from typing.json): onSearch(prefix, length) sends what the screen sends for a search, at
// the end of the wait. Only keys with no other key within the wait send one. Requests count against
// the gap to the next key, as in the browser, where they run while the next key comes. THINK_SCALE
// scales the gaps and the wait; with 0 nothing waits, but the same keys send searches.
export function typeInto(text, how, waitMs, onSearch) {
  const scale = config.thinkScale;
  for (const key of typingPlan(text, how, waitMs)) {
    const started = Date.now();
    if (key.sends) {
      if (scale > 0) pauseUntil(started + waitMs * scale);
      onSearch(key.prefix, key.prefix.length);
    }
    if (key.gapMs !== null && scale > 0) pauseUntil(started + key.gapMs * scale);
  }
}

// --- start-up

// Page load and log-in, as the browsing HARs record it (store-entry.har and the others: 17 requests,
// 18 with the log-in): start-up checks, `me` failing before log-in, the log-in, plugins, the store,
// then the dashboard's counts with the sync status, which the page reads twice (#3299).
export function startUp() {
  setJourney('startup');
  tab.loggedIn = false;
  for (;;) {
    gqlBatch([
      ['initialisationStatusAtStartup', {}],
      ['isCentralServer', {}],
      ['isCentralStandalone', {}],
      ['serverVersion', {}],
      ['displaySettings', { input: { logo: '', theme: '' } }],
    ]);
    gql('me', {}, { expectError: true });
    gql('isMaintenanceMode', {});
    const auth = gql('authToken', { username: tab.account.username, password: passwordFor(tab.account) });
    const user = auth && auth.authToken && auth.authToken.user;
    if (user) break;
    metrics.loginFailed.add(1);
    if (Date.now() + 30000 >= tab.endAt) return false;
    sleep(30);
  }
  metrics.logins.add(1);
  takeSessionLost();
  tab.loggedIn = true;
  gql('frontendPluginMetadata', { hostRuntime: 'solid' });
  gql('storeContext', { storeId: tab.storeId });
  const s = tab.storeId;
  gqlBatch([
    ['syncStatusAndQueue', {}],
    ['inboundShipmentCounts', { storeId: s }],
    ['inboundShipmentExternalCounts', { storeId: s }],
    ['requisitionCounts', { storeId: s }],
    ['outboundShipmentCounts', { storeId: s }],
    ['stockCounts', { storeId: s, daysTillExpired: 30 }],
    ['itemCounts', { storeId: s, lowStockThreshold: 3, highStockThreshold: 6 }],
  ]);
  gql('syncStatusAndQueue', {});
  return true;
}

// --- the tab's life

export function openTab(data, journeys, tabIndex) {
  tab.index = tabIndex;
  const a = tabAccount(tabIndex);
  tab.account = a.account;
  tab.storeId = a.storeId;
  tab.store = a.store;
  tab.t0 = data.t0;
  tab.endAt = config.mode === 'smoke' ? Date.now() + 3600 * 1000 : data.t0 + totalMs() - 5000;
  tab.syncEnds = data.syncEnds || [];
  tab.nextSync = 0;
  while (tab.syncEnds[tab.nextSync] !== undefined && tab.t0 + tab.syncEnds[tab.nextSync] <= Date.now()) tab.nextSync++;
  setStepTag();
  return startUp();
}

function runJourney(name, fn) {
  setJourney(name);
  const started = Date.now();
  let result = 'ok';
  try {
    result = fn() || 'ok';
  } catch (e) {
    result = 'error';
    console.warn(`[civ] ${name} threw: ${e && e.message}`);
  }
  metrics.journeyMs.add(Date.now() - started, { journey: name });
  metrics.journeys.add(1, { journey: name, result });
  setJourney('idle');
  if (takeSessionLost()) startUp();
  return result;
}

// Journeys on a Poisson schedule in absolute time: if one overruns, the next starts at once, and the
// lateness is recorded (journey_start_late_s), so a slow server doesn't quietly lower the load.
export function workUntilEnd(journeys) {
  const rateNow = () => {
    const m = setStepTag();
    return tabRates(tab.index, m, Math.round(config.tabsAt1x * m));
  };
  let rates = rateNow();
  let total = Object.values(rates).reduce((a, b) => a + b, 0) / 3600;
  if (total <= 0) {
    pauseUntil(tab.endAt);
    return;
  }
  let nextAt = Date.now() + expGap(total) * 1000;
  while (Date.now() < tab.endAt) {
    pauseUntil(nextAt);
    if (Date.now() >= tab.endAt) break;
    metrics.late.add(Math.max(0, Date.now() - nextAt) / 1000);
    rates = rateNow();
    total = Object.values(rates).reduce((a, b) => a + b, 0) / 3600;
    if (total > 0) {
      const name = weighted(rates);
      runJourney(name, () => journeys[name]());
    }
    nextAt += (total > 0 ? expGap(total) : 60) * 1000;
  }
}

// Smoke / warm-up: each journey once, in order, then one re-read.
export function eachJourneyOnce(journeys, names) {
  for (const name of names) {
    const r = runJourney(name, () => journeys[name]());
    console.log(`[civ] smoke: ${name} -> ${r}`);
  }
  reRead();
  console.log('[civ] smoke: sync re-read sent');
}
