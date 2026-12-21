# CIV central load test (k6)

Steps the load on a central server up from CIV's busiest hour (1×) to 2×, 3×, 5×, 7× … until it fails, so each build gets one figure: "fails at N× CIV's busiest hour". The plan is on [#3124](https://github.com/msupply-foundation/open-msupply-internal/issues/3124#issuecomment-7715421525). This is a first version: it has not yet been run under k6 (see "Status").

It sits beside James's November tooling (`../`, start with `../README.md`), which tested logins and a dispensing morning rush. This folder is self-contained: its own entry point, settings, journeys and capture scripts. It borrows his approach (requests sent the way the Solid front end sends them, per-VU session cookies, websockets in their own scenario) and his lessons: run k6 near the server, don't use the support account, spread the logins.

## How it works

1. **A fixed workload**, [`workload.json`](workload.json): the plan's action table, copied exactly, with where each figure came from. Its numbers are **3.4.0 requests per hour** of the operations each row counts (1,222 `items` requests an hour, not 1,222 searches typed). It stays the same for every build.
2. **Journeys rebuilt from each build's recordings.** [`build/extract-ops.mjs`](build/extract-ops.mjs) takes the GraphQL documents from the HAR files into `operations.civ.generated.js`; the journeys in `journeys/` send them in the recorded order, with the ids swapped for the test's data and fresh UUID v7s for anything a save creates (the HARs show v7 ids made in the browser).
3. **[`lib/rates.js`](lib/rates.js) turns rows into journeys per hour.** Each journey is driven by the row of the request only it sends (Create a prescription drives `dispense`), its sub-steps come from ratios (lines per prescription = line saves ÷ prescriptions), and requests one journey already sends are taken off another row first (item searches typed while adding lines aren't sent again by the item list journey). The rule is beside each journey in the code and printed at the start of every run.
4. **Each virtual user is one open tab** ([`lib/tab.js`](lib/tab.js)): it logs in with its own account, sends the 17-request page load, then runs journeys at its share of each rate. In the background it sends `refreshToken` when idle and, when a sync run ends, the re-read every tab sends at the same instant (#3352). A second scenario holds each tab's live sync-status websocket, with a ping every 15 s.
5. **Steps**: 10 minutes each; each step adds its tabs over its first minute.

### Typing

How much people type into the item picker and the patient search, and how fast, comes from CIV central's logs (14 Sep – 8 Dec 2026, the Solid front end on 3.3.x): [`typing.json`](typing.json), built by [`setup/typing_from_logs.py`](setup/typing_from_logs.py). [`lib/typing.js`](lib/typing.js) draws each run from it.

- **Item picker:** most people type 3 or 4 letters of the name. The gaps between keys have a median of 450 ms and vary a lot, between people and within a word.
- **Patient search:** about a third of codes arrive whole, pasted or scanned, and send one search. The rest are typed, often the whole 16–17 character code, with gaps of 400 ms at the median.
- **The wait:** a search goes out only when no key follows within the screen's wait, and always after the last key. `ITEM_SEARCH_WAIT_MS` and `PATIENT_SEARCH_WAIT_MS` set it: 300 and 400 ms on 3.5.0. For a build with #3379 (#3359), set `ITEM_SEARCH_WAIT_MS=400`.

A typed item run sends 3.4 searches at 300 ms (the logs show 3.45) and 2.9 at 400 ms. A typed patient code sends 6.4 (the logs show 6.9). Read straight from the logs, a 400 ms wait would have kept 82–89% of the searches the 300 ms wait sent, and the model keeps 87%. Before 22 Dec the journeys sent a search on every key: 8 or 15 per item and 29 per patient code, against the 4.5 and 6 the workload's conversions assume.

### Journeys at 1×

From `workload.json` by `lib/rates.js`, per hour (lines per journey in brackets):

| Journey | What it does (recording) | Normal weekday 12:00 | Month start 11:00 |
|---|---|---|---|
| `dispense` | prescriptions list, new, type the patient code, pick, add lines (type the start of the item's name, pick, save), comment, confirm (`prescription.har`) | 67 (2.55) | 62 (1.97) |
| `patientLookup` | the patient dialog typed, then cancelled (`dispensing.har`) | 96 | 67 |
| `openPrescription` | list, then a prescription (`dispensing.har`) | 72.7 | 49.3 |
| `outbound` | list, new for a customer, reference, add lines (typed), confirm as Allocated (`outbound.har`) | 74.3 (1.26) | 31.3 (1.85) |
| `openOutbound` | list, then a shipment (`customer-requisition.har`) | 40 | 23.4 |
| `itemList` | item list, then an item (`stock.har`) | 6.6 | 57.3 |
| `stocktakeOpen` | stocktakes list, then a stocktake (`stock.har`, `stocktake-count.har`) | 65 | 411.7 |
| `stocktakeCount` | count lines at their snapshot, OK & Next (`stocktake-count.har`) | 3 (3) | 40.3 (3) |
| `requisition` | response requisitions list, open one, open a line, save lines with OK & Next (`requisition-*.har`) | 58 (0.62) | 19 (2.79) |
| `internalOrder` | internal order, a line with CIV's plugin panel (`internal-order.har`) | 38 | 45 |

- **Insurance look-ups** aren't a journey of their own: `dispense` and `openPrescription` send them (279 an hour on a normal weekday against the row's 259).
- **Run a report** (8 and 12 an hour) isn't sent: there is no recording of a report yet. Every run says so.
- **Sync Now** drives the sync schedule (below), not a journey.

### Sync runs and the re-read

coms-v3's sync with legacy mSupply is off, so no real sync runs. The test copies what a run does to the browser: when it ends, every open tab re-reads at once. On 3.5.0's Solid front end that is `me`, `storeContext`, `masterLists` and `GET /custom-translations` (`frontend/src/api/syncStore.ts`, `onRunCompleted`). `setup()` builds the run times once, so every tab fires at the same instant:

- a scheduled run every 5 minutes;
- Sync Now presses at the workload's rate times the step's multiplier (25 or 69 an hour at 1×); a press starts a run 66% of the time (#3352: 1,838 runs from 2,785 presses), and a press during a run starts nothing;
- a pressed run restarts the 5-minute timer (#3352);
- a run lasts `SYNC_RUN_SECONDS` (20 s, an assumption).

What this leaves out: the run's own database work (changelog reads, about 32% of production's top-10 time), which is #3125's test. `SYNC_NOW_MUTATION=true` also sends the real `manualSync` from a tab at each press; off by default.

### Why ramping VUs, not an arrival rate per action

Each VU is a tab that stays open across the whole run, holding its session, its store and its background traffic. That is a closed model: `ramping-vus` adds the step's tabs (32 × N) and each runs until the end. An arrival-rate executor per action would hit each action's rate exactly, but its VUs only exist while running an action: idle tabs would send nothing, the re-read burst would be the size of whatever happened to be running, and an action's VU could be any tab.

The cost of a closed model is that a slow server quietly lowers the load. To avoid that, each tab's journeys are scheduled in absolute time (a Poisson process at its share of each rate): when one overruns, the next starts at once, and the lateness is recorded (`journey_start_late_s`). At 1× a tab is busy about a tenth of the time, so there is plenty of slack before tabs fall behind; when the late p95 climbs, that step's load was less than asked.

### The failure point

The proposed failure point (not agreed) is the first load at which any of these happens:

| Criterion | Where it's measured |
|---|---|
| Requests fail | k6: `gql_failed{step:xN}` under `FAIL_RATE` (1%): transport errors, HTTP errors and GraphQL `errors`. Saves the server refuses with its own error type are counted separately (`gql_refused`). |
| More than 1 in 20 openings of a ~50-line requisition take over 3 s | k6: `req_open_slow{step:xN,size:small}` under 5%. An opening is `requisitionDetail` with its context, sent together as the screen sends them; "small" is up to 100 lines, from the line count the server returns. |
| "DB pool exhausted" warnings, or requests waiting for a connection | Server log only: `capture/server-capture.sh` writes `pool.log` and `pool_per_minute.csv` |
| A sync run takes longer than its 5-minute gap | Can't be measured: no real sync runs on the copy, and k6 can't see one. #3125. |

The summary prints one line per step and "Fails at N×" for the first step over a k6 threshold. Line the step windows it prints (`[civ] step x3: … from – to`) up with the capture output for the other two. `ABORT_ON_FAIL=true` stops the run 60 s after a step crosses a threshold.

## Running it

### Install k6

`brew install k6` (macOS) or the packages at <https://grafana.com/docs/k6/latest/set-up/install-k6/>. Written against k6 1.x/2.x; it uses `k6/ws` for the websockets, so if a k6 version has dropped it, run with `LIVE_SYNC_WS=false`.

### What to fill in

Both files are built on the server from the copy's own data by the SQL and script in [`setup/`](setup/README.md), which also create the test accounts.

- **`data/accounts.json`** (gitignored; copy `data/accounts.example.json`): one entry per test account, `{ "username", "password", "storeIds": [...] }`. Leave `password` out to use `OMS_PASS` for all of them, so no password is written down. Tab *i* uses account *i mod accounts*, and that account's stores in turn. Use ordinary accounts with a typical CIV user's permissions, about 35 stores between them: not the support account (128,325 permission records).
- **`data/stores.json`** (gitignored; copy `data/stores.example.json`): what each store's tabs can do and the records they use:
  - `dispensary: true` and `patients: [{ id, code }]` for dispensing (the code, or its start, is typed, or the whole code pasted);
  - `items: [{ id, name }]` with stock to issue, for prescription and outbound lines (the start of the name is typed);
  - `supplies: true` for outbound shipments;
  - `requisitions: [{ id, lines, size }]`: response requisitions in status New, `size` small (~50 lines), medium, large (~1,300) or huge (~2,000); which one opens is drawn by `REQ_SIZE_MIX`;
  - `stocktakeIds`: stocktakes in status New for counting (counted at their snapshot, so finalising changes no stock);
  - `internalOrderIds`: program internal orders, for CIV's plugin panel.
  A journey runs only on tabs whose store has its data; the start of each run lists any journey no tab can do, with "NOT SENT".

### Settings

All `-e NAME=value`.

| Setting | Default | What it does |
|---|---|---|
| `BASE_URL` | (required) | the central server |
| `MODE` | `steps` | `steps` for the step-up; `smoke` for one tab running each journey once |
| `PROFILE` | `monthStart` | which busiest hour is 1×: `monthStart` (11:00, 30 Nov – 4 Dec) or `normal` (12:00) |
| `STEPS` | `1,2,3,5,7,10,14,20` | multipliers |
| `STEP_MINUTES` / `STEP_RAMP_SECONDS` | `10` / `60` | step length; time over which each step's new tabs open |
| `TABS_AT_1X` | `32` | open tabs at 1× (#3352: about 32 open at the pool-warning bursts) |
| `ACCOUNTS_FILE` / `STORES_FILE` | `data/accounts.json` / `data/stores.json` | relative to this folder, or absolute |
| `OMS_USER`, `STORE_IDS` | | one account for every tab instead of the accounts file (smoke test) |
| `OMS_PASS` | | password for accounts without one; pass it inline, never in a file |
| `READ_ONLY` | `false` | no saves: `dispense` and `outbound` don't run, requisitions and stocktakes open lines without saving |
| `JOURNEYS` | all | comma list to run only some |
| `THINK_SCALE` | `1` | multiplies people's pauses; `0` for no pauses or typing gaps (the same keys still send searches) |
| `ITEM_SEARCH_WAIT_MS` / `PATIENT_SEARCH_WAIT_MS` | `300` / `400` | how long the item picker and the patient search wait after a key before they search: 3.5.0's. Set the item one to `400` for a build with #3379 (#3359). How people type is in `typing.json` ("Typing") |
| `REFRESH_IDLE_SECONDS` | `60` | an idle tab sends `refreshToken` after this long without a request (the app uses the user's `tokenRefreshIntervalSeconds`; an idle tab sent 41 an hour) |
| `SYNC_EVERY_SECONDS`, `SYNC_RUN_SECONDS`, `SYNC_RUNS_PER_PRESS`, `SYNC_SEED` | `300`, `20`, `0.66`, `3124` | the sync schedule |
| `SYNC_NOW_MUTATION` | `false` | also send `manualSync` |
| `LIVE_SYNC_WS` | `true` | hold a websocket per tab |
| `FAIL_RATE`, `REQ_OPEN_SLOW_MS`, `REQ_OPEN_SLOW_SHARE` | `0.01`, `3000`, `0.05` | the failure point's thresholds |
| `REQ_OPEN_MIN` | `40` | a step with fewer small-requisition openings isn't judged on them (the table says "too few"): at 1x there are about 2 in 10 minutes |
| `ABORT_ON_FAIL` | `false` | stop once a step fails |
| `REQ_SIZE_MIX` | `small:0.90,medium:0.08,large:0.015,huge:0.005` | which size of requisition opens |
| `TAG` | `k6-loadtest` | put on everything the test creates (comment, reference) |
| `LANGUAGE` | `fr` | for the translations download |
| `PRESCRIPTION_STATUS` / `OUTBOUND_STATUS` | `VERIFIED` / `ALLOCATED` | the status each saving journey ends with, as recorded |
| `OUTPUT_DIR` | `output` | where the JSON summary goes (create it first) |

### A run, step by step

1. **Reset the server** to the 3.5.0 dump, then `VACUUM (ANALYZE)`. Mind the daily ledger check (#3354), which holds up background work for several minutes: 15 minutes after the app starts it runs if the last run (`key_value_store` row `LAST_LEDGER_FIX_RUN`, UTC) is over a day old, then checks again every 24 hours. If it will run during the test, start after it finishes (about 30 minutes after the restart); if the last run was under a day ago, start straight away. A restored dump keeps the dump's last run, so it will usually run. Every run changes data: prescriptions, shipments, requisition supply quantities, stocktake counts.
2. **Warm it up**: one smoke run (below). Coms-v3's slow statements ran 10–100 times faster the second time.
3. **On the server**, start the capture (as root, variables after `sudo`):
   ```bash
   sudo OMS_CONTAINER=omsupply-server PSQL_CMD='sudo -u postgres psql' PG_URL='dbname=open-msupply-database' \
     ./capture/server-capture.sh
   ```
   Add `RUN_START=<the time k6 prints> STEPS=... STEP_MINUTES=...` (restart it once k6 has printed `RUN START`) for a `pg_stat_statements` snapshot at each step boundary; otherwise it takes one at the start and one at the end. By hand, `capture/pgss-snapshot.sql` takes one (read-only), and `node capture/pgss-diff.mjs before.csv after.csv` ranks what ran between two. `capture/pgss-reset.sql` **writes**: it clears the statistics for everyone and needs a superuser; it's there for you to run if you choose, and the test doesn't need it.
4. **On the k6 machine** (near the server: the laptop in NZ was 270 ms away):
   ```bash
   ulimit -n 20000
   mkdir -p output
   ./capture/k6-host-capture.sh &        # the generator's own CPU, memory and connections
   OMS_PASS='…' k6 run -e BASE_URL=https://<server> civ.js 2>&1 | tee output/run.log
   ```
5. Stop both captures; fetch the server's tarball (it prints the `scp` line).
6. Read the summary's step table, then for the step it failed at (or the one before): `pool_per_minute.csv`, `pg.csv` (connections, waits), `host.csv`/`docker.csv`, and `pgss-diff.mjs` between that step's snapshots. If `k6-host-*.csv` shows the k6 machine busy, the step doesn't count.

### Smoke test

One tab, each journey its store can do, once, read-only:

```bash
mkdir -p output   # k6 can't make it, and the summary is saved there
OMS_PASS='…' k6 run -e BASE_URL=https://coms-v3.msupply.org -e MODE=smoke -e READ_ONLY=true \
  -e OMS_USER='<user>' -e STORE_IDS=F18EEE24627897419734DD9E9C3F1905 \
  -e STORES_FILE=data/stores.example.json civ.js
```

Each journey prints `-> ok` or why not (`empty`, `failed`, `error`), and any request that fails is logged once.

## A new build

The workload stays; the recordings change.

1. Record the journeys on the new build, as the recordings' READMEs say: [browsing](https://github.com/msupply-foundation/open-msupply-internal/tree/3293-measure-journeys/frontend/e2e/measure/civ-2026-12-15#recording-again) and [saving](https://github.com/msupply-foundation/open-msupply-internal/tree/3293-measure-journeys/frontend/e2e/measure/civ-2026-12-15-saving#recording-again). The saving journeys need fresh records (requisition 7434 has a shipment; stocktake 612 is finalised). Clean each HAR with `clean-har.py` before it leaves your machine.
2. `node build/extract-ops.mjs <browsing hars> <saving hars>` regenerates `operations.civ.generated.js` and `recorded/requests-per-step.json`.
3. `git diff recorded/requests-per-step.json` shows what each step now sends. Where a fix changed the requests (#3299's second sync status, #3339's search after a pick, #3384, #3391), change the matching journey in `journeys/` to send what the recording now sends, and the startup or re-read in `lib/tab.js` (#3352). A document the HARs don't hold is in `operations.extra.js`: check it against the build.
   If a search box's wait changed (#3359), set `ITEM_SEARCH_WAIT_MS` or `PATIENT_SEARCH_WAIT_MS` to the build's.
4. Smoke-test, then run.

## Files

| File | What it is |
|---|---|
| `civ.js` | entry: options, scenarios, thresholds, setup, summary |
| `workload.json` | 1× CIV, with sources |
| `typing.json`, `lib/typing.js` | how CIV's people type into the item picker and patient search, and which keys send a search ("Typing") |
| `files.js`, `lib/config.js` | the files read and the settings |
| `lib/rates.js` | workload rows → journeys per hour → each tab's share |
| `lib/clock.js` | steps and the sync schedule |
| `lib/tab.js` | a tab: log-in and page load, the journey schedule, idle `refreshToken`, the sync re-read, typing |
| `lib/gql.js` | requests as the Solid front end sends them, and the metrics |
| `journeys/*.js` | one function per journey |
| `operations.civ.generated.js` | GraphQL documents from the HARs (generated) |
| `operations.extra.js` | documents not in any HAR (`refreshToken`, `manualSync`, the subscription) |
| `recorded/requests-per-step.json` | what each recorded step sent (generated) |
| `data/*.example.json` | the data files' format, with the coms-v3 records used for the recordings |
| `capture/` | server capture, `pg_stat_statements` snapshot/diff/reset, the k6 machine's load |

## Status and open questions

- **First real k6 run (15 Dec 2026, k6 2.4.0):** the read-only smoke test on coms-v3 as `k6_user_0001` at F18EEE24: every read-only journey ok. It found one bug, since fixed: k6 2.x resolves `open()` from the calling module, so `files.js` now resolves paths itself. The saving journeys haven't been run yet.
- **Requests or actions.** The workload counts 3.4.0 requests. The conversions in `workload.json` (4.5 item searches per item picked, 6 patient searches per typed code, a re-read after each save in the React app, 3 edits per outbound shipment, 3 stocktake lines per sitting) decide how many people's actions that is. The weakest: 6 patient searches per typed code (0.38 a letter × 16 characters; k6 now sends about 7 a lookup on 3.5.0, typing as the logs show), inbound shipment edits counted as outbound, and the residual item list rate (6.6 an hour on a normal weekday) being the small difference of two large numbers. Checked against the logs on 16 Dec: stocktake openings had been taken from `stocktakeLines`, which is mostly line windows opening, giving 412 an hour; they now come from `stocktake` (53 an hour at month start, `openStocktake` in `workload.json`). Requisition openings (19 an hour) match the logs' 18–32 visits an hour. Shipment and prescription openings were too high: requests of `invoice` counted every re-read while someone worked in a record. They now come from visits (`shipmentOrPrescriptionVisits`: one store's reads of one record, ending after 60 s without one), which puts the open-only journeys at about 40 an hour at month start instead of 73.
- **Month-start stocktakes**: 412 stocktake openings an hour at 1× comes from 573 `stocktakeLines` requests; if the React app sent several per opening (paging, sorting), it's fewer.
- **Requisition sizes**: the mix (90% small, 8% medium, 1.5% large, 0.5% huge) is a guess from the plan's percentiles; it needs real requisitions of each size per supplying store.
- **The dashboard counts** at log-in are all six; a test account only sends those its permissions allow.
- **Tabs at 1×** is 32; the busiest hour had about 35 stores busy and 25 tabs re-reading per run.
- **The failure point**: `FAIL_RATE` 1% and the 3 s are placeholders until agreed; a sync run's length can't be measured here.
- **Not covered**: running a report, inbound shipments, the cold chain check (only for stores with the vaccine module), the sync run's own database load (#3125).
