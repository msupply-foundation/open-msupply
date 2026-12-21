// Settings, all from env vars (k6 run -e NAME=value). Read in the init context, where open() works.
// Every option is listed in the README's "Settings" table.
import { SharedArray } from 'k6/data';
import { readJson, workloadFile, typingFile } from '../files.js';

function env(name, def) {
  const v = __ENV[name];
  return v !== undefined && v !== '' ? v : def;
}
const num = (name, def) => Number(env(name, def));
const bool = (name, def) => {
  const v = env(name, undefined);
  return v === undefined ? def : v === 'true' || v === '1' || v === 'yes';
};

const baseUrl = env('BASE_URL', '');
if (!baseUrl) throw new Error('Set BASE_URL, e.g. -e BASE_URL=https://coms-v3.msupply.org (README, "Settings").');

// Accounts: one test user per open tab's store. OMS_USER (with OMS_PASS) runs everything as one
// account, for the smoke test; otherwise ACCOUNTS_FILE. A password may come from OMS_PASS instead of
// the file, so the file needn't hold one.
function loadAccounts() {
  if (env('OMS_USER', '')) {
    const storeIds = env('STORE_IDS', '').split(',').filter(Boolean);
    return [{ username: env('OMS_USER'), storeIds }];
  }
  return readJson(env('ACCOUNTS_FILE', 'data/accounts.json'), 'Accounts file');
}

// The accounts and stores files are read once and shared by every tab (SharedArray), not copied into
// each: at 640 tabs a copy each would take memory from Postgres when k6 runs on the server. A
// SharedArray element is read-only and parsed again on each access, so read it once and keep it.
const stores = new SharedArray('stores', () => readJson(env('STORES_FILE', 'data/stores.json'), 'Stores file').stores);
const accounts = new SharedArray('accounts', () => {
  const firstStore = stores.length ? [stores[0].storeId] : [];
  // A store an account names but the stores file doesn't describe can still open tabs: they only
  // browse (item list) and carry the background traffic.
  return loadAccounts().map(a => (a.storeIds && a.storeIds.length ? a : Object.assign({}, a, { storeIds: firstStore })));
});
const workload = workloadFile;

export const config = {
  baseUrl: baseUrl.replace(/\/$/, ''),
  graphqlUrl: baseUrl.replace(/\/$/, '') + '/graphql',
  mode: env('MODE', 'steps'), // steps | smoke
  profile: env('PROFILE', 'monthStart'), // monthStart | normal: which busiest hour is 1x
  steps: env('STEPS', '1,2,3,5,7,10,14,20').split(',').map(Number),
  stepMinutes: num('STEP_MINUTES', 10),
  stepRampSeconds: num('STEP_RAMP_SECONDS', 60),
  tabsAt1x: num('TABS_AT_1X', workload.sync.tabsOpenAt1x),
  readOnly: bool('READ_ONLY', false),
  journeys: env('JOURNEYS', '').split(',').filter(Boolean), // empty = all
  thinkScale: num('THINK_SCALE', 1),
  // How long a search box waits after a key before it searches: 3.5.0's item picker 300 ms, its
  // patient search 400 ms; builds with #3379 (#3359) wait 400 ms in both.
  itemSearchWaitMs: num('ITEM_SEARCH_WAIT_MS', 300),
  patientSearchWaitMs: num('PATIENT_SEARCH_WAIT_MS', 400),
  typing: typingFile,
  refreshIdleSeconds: num('REFRESH_IDLE_SECONDS', 60),
  syncEverySeconds: num('SYNC_EVERY_SECONDS', workload.sync.scheduledEverySeconds),
  syncRunSeconds: num('SYNC_RUN_SECONDS', 20),
  syncRunsPerPress: num('SYNC_RUNS_PER_PRESS', workload.sync.runsPerPress),
  syncSeed: num('SYNC_SEED', 3124),
  syncNowMutation: bool('SYNC_NOW_MUTATION', false),
  liveSyncWs: bool('LIVE_SYNC_WS', true),
  failRate: num('FAIL_RATE', 0.01),
  reqOpenSlowMs: num('REQ_OPEN_SLOW_MS', 3000),
  reqOpenSlowShare: num('REQ_OPEN_SLOW_SHARE', 0.05),
  reqOpenMin: num('REQ_OPEN_MIN', 40), // fewer small-requisition openings in a step: not judged on them
  abortOnFail: bool('ABORT_ON_FAIL', false),
  reqSizeMix: Object.fromEntries(
    env('REQ_SIZE_MIX', 'small:0.90,medium:0.08,large:0.015,huge:0.005')
      .split(',')
      .map(p => p.split(':'))
      .map(([k, v]) => [k, Number(v)])
  ),
  tag: env('TAG', 'k6-loadtest'),
  language: env('LANGUAGE', 'fr'),
  prescriptionStatus: env('PRESCRIPTION_STATUS', 'VERIFIED'),
  outboundStatus: env('OUTBOUND_STATUS', 'ALLOCATED'),
  outputDir: env('OUTPUT_DIR', 'output'),
  sharedPassword: env('OMS_PASS', ''),
  accounts,
  stores,
  workload,
};

export const passwordFor = account => account.password || config.sharedPassword;
