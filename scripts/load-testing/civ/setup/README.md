# Test accounts and data for the CIV load test (#3124)

The SQL and script that make k6's `data/accounts.json` and `data/stores.json` on a copy of CIV central (the anonymised copy, #3292, on 3.5.0, PostgreSQL, sync not running). They were run on coms-v3 on 15 Dec 2026, and the choices that run made are given in each step. Rerun them on each copy: the accounts live in that copy's database.

| File | Writes? | What it does |
|---|---|---|
| `09a-precheck.sql` | no | settings login depends on, existing k6 accounts, bcrypt cost of real accounts, pgcrypto, permission rows per account |
| `09b-busy-stores.sql` | no | the stores busy in CIV's peak hours; writes `/tmp/k6-busy-stores.txt` and `.csv` |
| `09c-typical-permissions.sql` | no | the permission sets real accounts hold in those stores, most common first |
| `09d-per-vu-data.sql` | no | editable requisitions by size, items with stock, patients, stocktakes; writes 4 CSVs of ids to `/tmp` |
| `09e-WRITE-create-k6-accounts.sql` | **yes** | creates the accounts; dry run (ROLLBACK) unless `-v commit=yes`; writes `/tmp/k6-accounts.csv` |
| `09f-WRITE-drop-k6-accounts.sql` | **yes** | removes them; dry run unless `-v commit=yes` |
| `10-names-codes.sql` | no | item names and patient codes for the ids 09d picked |
| `build_k6_data.py` | files only | turns the CSVs into `data/accounts.json` and `data/stores.json`; prints counts only |
| `typing_from_logs.py` | `../typing.json` only | how people type into the item picker and patient search, from central's anonymised logs ("Typing" below) |

What prints is ids and counts only: no real usernames, patient names or codes. Patient codes do reach `/tmp/k6-patient-codes.csv` and `data/stores.json` (k6 types them into the patient search), so build `stores.json` on the server and don't copy either file off it.

## How the accounts work

- **Login on central checks the local `user_account` row with bcrypt.** It doesn't ask legacy mSupply, so an account made in the database can log in, as long as the server knows it's central (step 0).
- **There's no API or CLI for making users on a central that syncs with legacy mSupply**, so it's SQL. Sync wouldn't touch the k6 accounts if it ran: legacy only sends and deletes its own users, and the k6 rows write no changelog.
- **`k6_user_0001` … `k6_user_1000`, one password for all**, stored only as a bcrypt hash. Ids start `k6u_`, made the same way as James's `k6_dispenser` (`scripts/load-testing/setup/create-test-user.sql`), so his drop script works on them too.
- **Spread over the busy stores.** Account n's home store is store ((n−1) mod S)+1 in 09b's list, busiest first, so any first N accounts spread evenly.
- **Each store's most common permission set among real accounts** (09c section 5), leaving out accounts with more than 50 stores (support and admin), and never `SERVER_ADMIN`. `extra_perms` adds what a journey needs and the typical set lacks.
- **A login must be on this site.** Only stores whose `site_id` is central's own site can be logged into, which is about 130 stores on the CIV copy; 09b only picks those.
- **Log in once per tab and keep the session.** Each login costs a bcrypt check: James measured about 33 a second on 8 cores. `civ.js` logs in only the accounts the run uses.

## Steps

Run them on the database host. The read-only scripts all run the same way (`env` is there because sudo drops exported variables):

```
RO="sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=120s -c lock_timeout=5s' psql -d open-msupply-database"
```

Copy this folder to `/tmp/k6sql/` first: the postgres user can't read `/home/ubuntu`.

**0. Check the server thinks it's central.**
`curl -s https://<host>/graphql -H 'content-type: application/json' -d '{"query":"{ isCentralServer }"}'`
In 3.5.0 a server only knows it's central once a sync has run since it started, or with `server.override_is_central_server: true` in its config. If it says `false` and the legacy server at the sync URL can be reached, login asks legacy and refuses the k6 accounts. A server that doesn't think it's central also isn't a fair copy of CIV central.

**1. Precheck.** `eval $RO -f /tmp/k6sql/09a-precheck.sql`. Section 4 gives the bcrypt cost most real accounts use.

**2. Busy stores.** `eval $RO -f /tmp/k6sql/09b-busy-stores.sql -v n_stores=46 -v peak_hours=11,12 -v from_date=2026-11-21 -v to_date=2026-12-08`
coms-v3 used those values: 46 stores, CIV's busiest hours in its logs (11:00–12:59 UTC, weekdays).

**3. Typical permissions.** `eval $RO -f /tmp/k6sql/09c-typical-permissions.sql`. It shows what to put in `extra_perms`.

**4. Per-user data.** `eval $RO -f /tmp/k6sql/09d-per-vu-data.sql`. Writes the four CSVs to `/tmp`.

**5. Create the accounts, dry run first.**
```
sudo -u postgres env PGOPTIONS='-c statement_timeout=300s -c lock_timeout=5s' \
  psql -d open-msupply-database -f /tmp/k6sql/09e-WRITE-create-k6-accounts.sql \
  -v n_accounts=1000 -v stores_per_user=1 -v bcrypt_cost=<from step 1> \
  -v extra_perms=STOCK_LINE_QUERY,STOCKTAKE_QUERY,STOCKTAKE_MUTATE,REQUISITION_QUERY,REQUISITION_MUTATE,INBOUND_SHIPMENT_QUERY,INBOUND_SHIPMENT_MUTATE,OUTBOUND_SHIPMENT_QUERY,OUTBOUND_SHIPMENT_MUTATE,PRESCRIPTION_QUERY,PRESCRIPTION_MUTATE,PATIENT_QUERY,REPORT
```
That `extra_perms` list is what coms-v3 needed for every journey to pass its smoke test in every store. Without it, the internal order journey was refused in some stores.
It asks for the password (it shows as you type; 12+ characters). To keep the password off the server, make the hash locally and pass it instead: `-v hash="$(htpasswd -bnBC 12 '' "$K6_PASSWORD" | tr -d ':\n')"`.
It ends in ROLLBACK. Check `accounts_that_cannot_log_in` is 0, then run the same command with `-v commit=yes`.

**6. Item names and patient codes.** `eval $RO -f /tmp/k6sql/10-names-codes.sql`

**7. Build the data files**, from the `civ` folder on the server: `python3 -I setup/build_k6_data.py /tmp .`
It writes `data/accounts.json` and `data/stores.json` and prints counts. On coms-v3: 1,000 accounts and 46 stores (30 dispense, 16 supply), with 499 requisitions to open (220 small, 143 medium, 133 large, 3 huge).

**8. Check an account logs in**, then run the smoke test in the main README:
```
read -rs K6_PASSWORD
jq -n --arg p "$K6_PASSWORD" '{query:"query($u:String!,$p:String!){authToken(username:$u,password:$p){__typename ... on AuthTokenError{error{__typename description}}}}",variables:{u:"k6_user_0001",p:$p}}' \
  | curl -s https://<host>/graphql -H 'content-type: application/json' --data @-
```
`"__typename":"AuthToken"` means it works. `NoSiteAccess` means the account's store isn't on this site.

**Afterwards.** `09f-WRITE-drop-k6-accounts.sql` removes every `k6_user_` account with its stores and permissions (dry run unless `-v commit=yes`). It leaves James's `k6_dispenser` and what the test made. Restoring the dump removes everything.

## Keep in mind

- **Runs change the copy.** k6 saves requisition lines, prescriptions, shipments and stocktake lines. It doesn't finalise anything, so reruns work, but compare builds on a freshly restored copy.
- **The password can reach the Postgres log** if 09e's statement fails or the server logs every statement. The `htpasswd` route avoids that.
- **09b counts records users made or changed, not screens viewed**, so "busy" means busy saving.

## Typing

`typing_from_logs.py` builds `../typing.json` from central's anonymised server logs: `python3 -I typing_from_logs.py <log dir>`, about a minute. The anonymised logs keep each search's length but not its text. The script prints totals and fitted figures only. It reads the item picker's `items` searches and the patient search's `patientSearch` searches, splits each store's searches into typing runs, and fits how long people take between keys. Those logs are from the Solid front end on 3.3.x, which waited 300 ms after a key before searching, so keys typed less than 300 ms apart only show up as letters added together. The fit simulates typing through that same wait. Its `check` figures compare the result with the logs, and the docstring says how a run is found.

To check `lib/typing.js` against it, count the searches a plan sends with node, e.g. for a typed item run at 400 ms:
`node --input-type=module -e "import {readFileSync as r} from 'node:fs'; const {typingPlan:p}=await import('$PWD/../lib/typing.js'); const t=JSON.parse(r('../typing.json','utf8')); let n=0; for(let i=0;i<4e4;i++) n+=p('x'.repeat(30),t.item,400).filter(k=>k.sends).length; console.log(n/4e4)"`
It should come close to `check.typedRunSearchesModel` (2.91 for 400).
